package parity

import (
	"fmt"
	"reflect"
	"strings"
)

// Compare checks an implementation response against one golden response.
// JSON object order is ignored. Status, JSON field presence, array order,
// scalar types, selected headers, and raw non-success bodies remain exact.
func (c *Corpus) Compare(expected Response, actual Response) error {
	if expected.Status != actual.Status {
		return fmt.Errorf("status mismatch: expected %d, got %d", expected.Status, actual.Status)
	}
	if err := compareSelectedHeaders(expected.Headers, actual.Headers, c.SelectedResponseHeaders); err != nil {
		return err
	}
	if expected.Status >= 400 || !expected.HasDecodedBody {
		if expected.Body != actual.Body {
			return fmt.Errorf("raw body mismatch: expected %q, got %q", expected.Body, actual.Body)
		}
		return nil
	}

	expectedJSON, err := decodeJSON(expected.DecodedBody)
	if err != nil {
		return fmt.Errorf("invalid expected decoded body: %w", err)
	}
	actualJSON, err := decodeJSON([]byte(actual.Body))
	if err != nil {
		return fmt.Errorf("actual body is not valid JSON: %w", err)
	}
	if !reflect.DeepEqual(expectedJSON, actualJSON) {
		return fmt.Errorf("JSON semantics mismatch: expected %s, got %s", expected.DecodedBody, actual.Body)
	}
	return nil
}

func compareSelectedHeaders(expected, actual map[string]string, selected []string) error {
	actualLower := make(map[string]string, len(actual))
	for name, value := range actual {
		lower := strings.ToLower(name)
		if previous, exists := actualLower[lower]; exists && previous != value {
			return fmt.Errorf("actual response has conflicting values for header %q", lower)
		}
		actualLower[lower] = value
	}
	for _, name := range selected {
		expectedValue, expectedPresent := expected[name]
		actualValue, actualPresent := actualLower[name]
		if expectedPresent != actualPresent || expectedValue != actualValue {
			return fmt.Errorf("header %q mismatch: expected (%t, %q), got (%t, %q)", name, expectedPresent, expectedValue, actualPresent, actualValue)
		}
	}
	return nil
}
