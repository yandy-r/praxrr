package httpserver

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yandy-r/praxrr/packages/praxrr-parser/internal/contract"
)

type parserFunc func(string, contract.MediaType) contract.ParseResponse

func (parse parserFunc) Parse(title string, mediaType contract.MediaType) contract.ParseResponse {
	return parse(title, mediaType)
}

func TestBatchParseRejectsWholeRequestBeforeParsing(t *testing.T) {
	item := `{"title":"a","type":"movie"}`
	tests := []struct {
		name   string
		body   string
		status int
		want   string
	}{
		{name: "missing items", body: `{}`, status: http.StatusBadRequest, want: `{"error":"At least one item is required"}`},
		{name: "null items", body: `{"items":null}`, status: http.StatusBadRequest, want: `{"error":"At least one item is required"}`},
		{name: "empty items", body: `{"items":[]}`, status: http.StatusBadRequest, want: `{"error":"At least one item is required"}`},
		{name: "malformed JSON", body: `{"items":[`, status: http.StatusBadRequest},
		{name: "wrong item type", body: `{"items":["a"]}`, status: http.StatusBadRequest},
		{
			name:   "too many items",
			body:   `{"items":[` + strings.Repeat(item+",", 100) + item + `]}`,
			status: http.StatusRequestEntityTooLarge,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			parser := &recordingParser{}
			handler := newHandler("test", parser, &recordingMatcher{}, nil)
			response := performJSONRequest(handler, "/parse/batch", test.body)
			if response.Code != test.status || response.Body.String() != test.want {
				t.Fatalf("response = %d %q, want %d %q", response.Code, response.Body.String(), test.status, test.want)
			}
			if parser.calls != 0 {
				t.Fatalf("rejected batch parsed %d items", parser.calls)
			}
		})
	}
}

func TestBatchParseRejectsWrongMethod(t *testing.T) {
	response := httptest.NewRecorder()
	NewHandler("test", nil).ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/parse/batch", nil))
	if response.Code != http.StatusMethodNotAllowed || response.Header().Get("Allow") != http.MethodPost {
		t.Fatalf("response = %d Allow=%q", response.Code, response.Header().Get("Allow"))
	}
}

func TestBatchParseIsolatesPanicWithoutLoggingContent(t *testing.T) {
	const secret = "PRIVATE_RELEASE_NAME"
	var logs bytes.Buffer
	handler := newHandler("test", parserFunc(func(title string, _ contract.MediaType) contract.ParseResponse {
		if title == secret {
			panic(title)
		}
		response := contract.NewParseResponse()
		response.Title = title
		return response
	}), &recordingMatcher{}, slog.New(slog.NewJSONHandler(&logs, nil)))

	response := performJSONRequest(handler, "/parse/batch",
		`{"items":[{"title":" ","type":"movie"},{"title":"`+secret+`","type":"movie"},{"title":"after","type":"series"}]}`)
	var body contract.BatchParseResponse
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusOK || len(body.Results) != 3 {
		t.Fatalf("response = %d %s", response.Code, response.Body)
	}
	if panicked := body.Results[1]; panicked.Result != nil || panicked.ErrorClass == nil ||
		*panicked.ErrorClass != contract.ParseItemInternal {
		t.Fatalf("panicked item = %+v, want only the internal class", panicked)
	}
	if after := body.Results[2]; after.ErrorClass != nil || after.Result == nil || after.Result.Title != "after" {
		t.Fatalf("sibling after panic = %+v", after)
	}

	output := logs.String()
	if strings.Contains(output, secret) || strings.Contains(response.Body.String(), secret) {
		t.Fatal("panicked title leaked")
	}
	for _, metadata := range []string{
		`"route":"/parse/batch"`, `"outcome":"partial"`, `"text_count":3`, `"error_class":"internal"`,
	} {
		if !strings.Contains(output, metadata) {
			t.Fatalf("log missing %s: %s", metadata, output)
		}
	}
}

func TestBatchParseReturnsFinishedItemsAtDeadline(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 250*time.Millisecond)
	defer cancel()
	handler := newHandler("test", parserFunc(func(title string, _ contract.MediaType) contract.ParseResponse {
		<-ctx.Done()
		response := contract.NewParseResponse()
		response.Title = title
		return response
	}), &recordingMatcher{}, nil)
	handler.parseWorkers = make(chan struct{}, 1)
	response := performBatchParse(ctx, handler)

	var body contract.BatchParseResponse
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusOK || len(body.Results) != 2 {
		t.Fatalf("response = %d %s", response.Code, response.Body)
	}
	if body.Results[0].Result == nil || body.Results[0].Result.Title != "a" {
		t.Fatalf("finished item = %+v, want its result", body.Results[0])
	}
	if late := body.Results[1]; late.Result != nil || late.ErrorClass == nil || *late.ErrorClass != contract.ParseItemTimeout {
		t.Fatalf("unstarted item = %+v, want request_timeout", late)
	}
}

func TestBatchParseStopsWhenCancelled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	calls := 0
	handler := newHandler("test", parserFunc(func(string, contract.MediaType) contract.ParseResponse {
		calls++
		cancel()
		return contract.NewParseResponse()
	}), &recordingMatcher{}, nil)
	handler.parseWorkers = make(chan struct{}, 1)
	response := performBatchParse(ctx, handler)
	if response.Code != http.StatusServiceUnavailable || response.Body.Len() != 0 || calls != 1 {
		t.Fatalf("response = %d %q after %d items, want empty 503 after 1", response.Code, response.Body, calls)
	}
}

func TestBatchParseSharesWorkersAcrossRequests(t *testing.T) {
	var active, peak atomic.Int32
	handler := newHandler("test", parserFunc(func(string, contract.MediaType) contract.ParseResponse {
		current := active.Add(1)
		for seen := peak.Load(); current > seen && !peak.CompareAndSwap(seen, current); seen = peak.Load() {
		}
		time.Sleep(5 * time.Millisecond)
		active.Add(-1)
		return contract.NewParseResponse()
	}), &recordingMatcher{}, nil)
	handler.parseWorkers = make(chan struct{}, 2)
	var requests sync.WaitGroup
	for range 4 {
		requests.Go(func() { performBatchParse(context.Background(), handler) })
	}
	requests.Wait()
	if got := peak.Load(); got != 2 {
		t.Fatalf("peak concurrent titles = %d, want the shared limit 2", got)
	}
}

func performBatchParse(ctx context.Context, handler http.Handler) *httptest.ResponseRecorder {
	request := httptest.NewRequestWithContext(ctx, http.MethodPost, "/parse/batch",
		strings.NewReader(`{"items":[{"title":"a","type":"movie"},{"title":"b","type":"movie"}]}`))
	request.Header.Set("Content-Type", "application/json")
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	return response
}
