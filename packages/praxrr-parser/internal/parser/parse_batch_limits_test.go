package parser

import (
	"strings"
	"testing"

	"github.com/yandy-r/praxrr/packages/praxrr-parser/internal/contract"
)

func TestLimitParseBatchBoundaries(t *testing.T) {
	t.Parallel()

	if err := ValidateParseBatch(make([]contract.ParseRequest, maxParseBatchItems)); err != nil {
		t.Fatalf("maximum item count rejected: %v", err)
	}
	assertLimitClass(t, ValidateParseBatch(make([]contract.ParseRequest, maxParseBatchItems+1)), limitParseBatchItems)

	// Multi-byte titles prove the total counts characters, not bytes.
	items := make([]contract.ParseRequest, maxParseBatchCharacters/maxTextCharacters)
	for index := range items {
		items[index].Title = strings.Repeat("é", maxTextCharacters)
	}
	if err := ValidateParseBatch(items); err != nil {
		t.Fatalf("maximum total characters rejected: %v", err)
	}
	items = append(items, contract.ParseRequest{Title: "x"})
	assertLimitClass(t, ValidateParseBatch(items), limitParseBatchCharacters)
}
