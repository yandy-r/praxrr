package parser

import (
	"context"
	"errors"
	"sync"

	"github.com/yandy-r/praxrr/packages/praxrr-parser/internal/contract"
)

// ErrMatcherAtCapacity is returned before pattern compilation when every
// expensive-request slot is occupied. It intentionally contains no request
// content and lets the HTTP boundary apply a stable overload policy.
var ErrMatcherAtCapacity = errors.New("parser matcher at capacity")

type dynamicRegex interface {
	isMatch(string) (bool, regexFailure)
}

type dynamicRegexCompiler func(string) (dynamicRegex, regexFailure)

// Matcher owns admission and scheduling for caller-supplied regular
// expressions. Health checks do not acquire its semaphore, so filling regex
// capacity cannot make health wait behind queued match requests.
type Matcher struct {
	workers  int
	requests chan struct{}
	compile  dynamicRegexCompiler
}

// NewMatcher constructs the process-wide matcher service. Callers should share
// one instance so the active-request limit applies across HTTP requests.
func NewMatcher() *Matcher {
	return newMatcher(regexWorkerCount(), activeRegexRequestLimit(), func(pattern string) (dynamicRegex, regexFailure) {
		return compileDynamicRegex(pattern)
	})
}

func newMatcher(workers, requestLimit int, compile dynamicRegexCompiler) *Matcher {
	if workers < 1 {
		workers = 1
	}
	if requestLimit < 1 {
		requestLimit = 1
	}
	return &Matcher{
		workers:  workers,
		requests: make(chan struct{}, requestLimit),
		compile:  compile,
	}
}

// RequestLimit returns the matcher admission capacity set at construction.
func (m *Matcher) RequestLimit() int {
	return cap(m.requests)
}

// MatchPatterns evaluates patterns with .NET-compatible, case-insensitive
// semantics. Invalid patterns and engine failures are isolated as false.
func (m *Matcher) MatchPatterns(ctx context.Context, text string, patterns []string) (contract.MatchResponse, error) {
	batch, err := m.match(ctx, []string{text}, patterns)
	if err != nil {
		return contract.NewMatchResponse(), err
	}
	return contract.MatchResponse{Results: batch.Results[text]}, nil
}

// MatchPatternsBatch evaluates the unique text-pattern matrix. Duplicate input
// values collapse to the same map keys as the legacy dictionaries.
func (m *Matcher) MatchPatternsBatch(
	ctx context.Context,
	texts []string,
	patterns []string,
) (contract.BatchMatchResponse, error) {
	return m.match(ctx, texts, patterns)
}

func (m *Matcher) match(ctx context.Context, texts, patterns []string) (contract.BatchMatchResponse, error) {
	// Limit validation must precede admission and compilation. Besides avoiding
	// expensive rejected work, this gives one-over requests deterministic errors
	// even when the service is busy.
	if err := validateRegexWork(texts, patterns); err != nil {
		return contract.NewBatchMatchResponse(), err
	}
	if err := ctx.Err(); err != nil {
		return contract.NewBatchMatchResponse(), err
	}
	if !m.acquire() {
		return contract.NewBatchMatchResponse(), ErrMatcherAtCapacity
	}
	defer m.release()

	uniquePatterns := uniqueStrings(patterns)
	compiled := make([]compiledDynamicPattern, len(uniquePatterns))
	for index, pattern := range uniquePatterns {
		if err := ctx.Err(); err != nil {
			return contract.NewBatchMatchResponse(), err
		}
		regex, failure := m.compile(pattern)
		compiled[index] = compiledDynamicPattern{
			pattern: pattern,
			regex:   regex,
			valid:   failure == regexFailureNone && regex != nil,
		}
	}

	uniqueTexts := uniqueStrings(texts)
	jobs := make(chan int)
	results := make([]map[string]bool, len(uniqueTexts))
	var workerGroup sync.WaitGroup
	for range min(m.workers, len(uniqueTexts)) {
		workerGroup.Go(func() {
			for index := range jobs {
				matches := matchText(ctx, uniqueTexts[index], compiled)
				if matches == nil {
					return
				}
				results[index] = matches
			}
		})
	}

feedJobs:
	for index := range uniqueTexts {
		select {
		case <-ctx.Done():
			break feedJobs
		case jobs <- index:
		}
	}
	close(jobs)
	// An in-flight regex can finish within its own timeout. Join the workers
	// before freeing admission so repeated cancellations cannot stack up work.
	workerGroup.Wait()
	if err := ctx.Err(); err != nil {
		return contract.NewBatchMatchResponse(), err
	}

	response := contract.NewBatchMatchResponse()
	for index, text := range uniqueTexts {
		response.Results[text] = results[index]
	}
	return response, nil
}

func (m *Matcher) acquire() bool {
	select {
	case m.requests <- struct{}{}:
		return true
	default:
		return false
	}
}

func (m *Matcher) release() {
	<-m.requests
}

type compiledDynamicPattern struct {
	pattern string
	regex   dynamicRegex
	valid   bool
}

func matchText(ctx context.Context, text string, patterns []compiledDynamicPattern) map[string]bool {
	matches := make(map[string]bool, len(patterns))
	for _, pattern := range patterns {
		if ctx.Err() != nil {
			return nil
		}
		matched := false
		if pattern.valid {
			var failure regexFailure
			matched, failure = pattern.regex.isMatch(text)
			if failure != regexFailureNone {
				matched = false
			}
		}
		matches[pattern.pattern] = matched
	}
	return matches
}

func uniqueStrings(values []string) []string {
	unique := make([]string, 0, len(values))
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		if _, ok := seen[value]; ok {
			continue
		}
		seen[value] = struct{}{}
		unique = append(unique, value)
	}
	return unique
}
