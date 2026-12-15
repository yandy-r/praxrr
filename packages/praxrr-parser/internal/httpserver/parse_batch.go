package httpserver

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"

	"github.com/yandy-r/praxrr/packages/praxrr-parser/internal/contract"
	parserdomain "github.com/yandy-r/praxrr/packages/praxrr-parser/internal/parser"
)

// handleBatchParse parses many titles inside one admission slot. A failed item
// yields an error class in its own position instead of failing its
// siblings; only batch-wide problems reject the request.
func (handler *Handler) handleBatchParse(writer http.ResponseWriter, request *http.Request) requestOutcome {
	const route = "/parse/batch"
	if request.Method != http.MethodPost {
		writeMethodNotAllowed(writer, http.MethodPost)
		return rejected(route, http.StatusMethodNotAllowed, "method_not_allowed")
	}
	if !acceptsJSON(request.Header.Get("Content-Type")) {
		writeEmpty(writer, http.StatusUnsupportedMediaType)
		return rejected(route, http.StatusUnsupportedMediaType, "unsupported_media_type")
	}

	var payload contract.BatchParseRequest
	if status, class := decodeRequest(request.Body, &payload); status != 0 {
		writeEmpty(writer, status)
		return rejected(route, status, class)
	}
	outcome := success(route, http.StatusOK)
	outcome.textCount = len(payload.Items)

	if len(payload.Items) == 0 {
		writeJSON(writer, http.StatusBadRequest, contract.ErrorResponse{Error: contract.ErrorItemsRequired})
		return rejectedWithCounts(outcome, http.StatusBadRequest, "items_required")
	}
	if err := parserdomain.ValidateParseBatch(payload.Items); err != nil {
		writeEmpty(writer, http.StatusRequestEntityTooLarge)
		return rejectedWithCounts(outcome, http.StatusRequestEntityTooLarge, "request_limit")
	}

	ctx := request.Context()
	results := handler.parseItems(ctx, payload.Items)
	// A deadline still returns the finished items; nobody reads a cancelled one.
	if err := ctx.Err(); errors.Is(err, context.Canceled) {
		status, class := requestContextFailure(err)
		writeEmpty(writer, status)
		return rejectedWithCounts(outcome, status, class)
	}
	for _, item := range results {
		if item.ErrorClass == nil {
			continue
		}
		outcome.kind = "partial"
		// Prefer service faults over invalid input: they are what operators act on.
		if outcome.errorClass == "" || *item.ErrorClass == contract.ParseItemInternal ||
			(*item.ErrorClass == contract.ParseItemTimeout && outcome.errorClass != string(contract.ParseItemInternal)) {
			outcome.errorClass = string(*item.ErrorClass)
		}
	}
	writeJSON(writer, http.StatusOK, contract.BatchParseResponse{Results: results})
	return outcome
}

// parseItems returns one outcome per item in request order. Workers are shared
// by every batch because static regex timeouts are wall-clock: oversubscribing
// the CPU could change results. Parsing one title is not interruptible, so the
// request budget is enforced before each title starts.
func (handler *Handler) parseItems(ctx context.Context, items []contract.ParseRequest) []contract.BatchParseItem {
	results := make([]contract.BatchParseItem, len(items))
	var workers sync.WaitGroup
	for index, item := range items {
		class := validateParseItem(item)
		if class == "" && !handler.acquireParseWorker(ctx) {
			class = contract.ParseItemTimeout
		}
		if class != "" {
			results[index].ErrorClass = &class
			continue
		}
		workers.Go(func() {
			defer func() { <-handler.parseWorkers }()
			results[index] = handler.parseItem(item)
		})
	}
	workers.Wait()
	return results
}

func (handler *Handler) acquireParseWorker(ctx context.Context) bool {
	select {
	case handler.parseWorkers <- struct{}{}:
		// select picks randomly when a slot and the deadline are both ready.
		if ctx.Err() != nil {
			<-handler.parseWorkers
			return false
		}
		return true
	case <-ctx.Done():
		return false
	}
}

// parseItem isolates a parser panic to its own item, as separate /parse
// requests would. The recovered value is dropped because it can echo the title.
func (handler *Handler) parseItem(item contract.ParseRequest) (outcome contract.BatchParseItem) {
	defer func() {
		if recover() != nil {
			class := contract.ParseItemInternal
			outcome = contract.BatchParseItem{ErrorClass: &class}
		}
	}()
	result := handler.parser.Parse(item.Title, *item.Type)
	return contract.BatchParseItem{Result: &result}
}

// validateParseItem returns the reason one title cannot be parsed, or "". The
// order is part of the /parse contract.
func validateParseItem(item contract.ParseRequest) contract.ParseItemErrorClass {
	if strings.TrimSpace(item.Title) == "" {
		return contract.ParseItemTitleRequired
	}
	if item.Type == nil || (*item.Type != contract.MediaTypeMovie && *item.Type != contract.MediaTypeSeries) {
		return contract.ParseItemTypeRequired
	}
	if parserdomain.ValidateParseTitle(item.Title) != nil {
		return contract.ParseItemRequestLimit
	}
	return ""
}
