package parity

import (
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/yandy-r/praxrr/packages/praxrr-parser/internal/contract"
)

const (
	parseBatchItemLimit      = 100
	parseBatchCharacterLimit = 50000
)

// parseBatchGolden pins the Go-only /parse/batch envelope. It has no legacy
// oracle; TestParseBatchMatchesParseOracle ties item bodies to the C# corpus.
type parseBatchGolden struct {
	Cases []struct {
		ID       string          `json:"id"`
		Request  json.RawMessage `json:"request"`
		Status   int             `json:"status"`
		Response json.RawMessage `json:"response"`
	} `json:"cases"`
}

func TestParseBatchGolden(t *testing.T) {
	var golden parseBatchGolden
	decodeFoundationJSON(t, filepath.Join(goldenDir, "parse-batch.json"), &golden)
	if len(golden.Cases) == 0 {
		t.Fatal("parse batch golden has no cases")
	}
	baseURL := startParityServer(t)
	client := &http.Client{Timeout: 5 * time.Second}
	for _, test := range golden.Cases {
		t.Run(test.ID, func(t *testing.T) {
			response := postJSON(t, client, baseURL+"/parse/batch", string(test.Request))
			defer func() { _ = response.Body.Close() }()
			body, err := io.ReadAll(response.Body)
			if err != nil {
				t.Fatal(err)
			}
			if response.StatusCode != test.Status {
				t.Fatalf("status = %d, want %d", response.StatusCode, test.Status)
			}
			assertSameJSON(t, body, test.Response)
		})
	}
}

// Every captured /parse observation must produce the same body, or the matching
// error class, when its request is sent as a batch item.
func TestParseBatchMatchesParseOracle(t *testing.T) {
	errorClasses := map[string]contract.ParseItemErrorClass{
		contract.ErrorTitleRequired: contract.ParseItemTitleRequired,
		contract.ErrorTypeRequired:  contract.ParseItemTypeRequired,
	}
	type expectation struct {
		record Record
		class  contract.ParseItemErrorClass
	}
	var items []json.RawMessage
	var expected []expectation
	for _, record := range mustLoadGolden(t).Records {
		if record.Request.Method != http.MethodPost || record.Request.Path != "/parse" {
			continue
		}
		want := expectation{record: record}
		if record.Response.Status != http.StatusOK {
			var failure contract.ErrorResponse
			// Transport-level rejections have no per-item equivalent.
			if json.Unmarshal([]byte(record.Response.Body), &failure) != nil || errorClasses[failure.Error] == "" {
				continue
			}
			want.class = errorClasses[failure.Error]
		}
		items = append(items, json.RawMessage(record.Request.Body))
		expected = append(expected, want)
	}
	if len(items) <= wantDomainRecords {
		t.Fatalf("oracle /parse items = %d, want more than the %d domain records", len(items), wantDomainRecords)
	}

	baseURL := startParityServer(t)
	client := &http.Client{Timeout: 15 * time.Second}
	for start := 0; start < len(items); start += parseBatchItemLimit {
		end := min(start+parseBatchItemLimit, len(items))
		response := postJSON(t, client, baseURL+"/parse/batch",
			mustJSON(t, map[string]any{"items": items[start:end]}))
		if response.StatusCode != http.StatusOK {
			t.Fatalf("batch status = %d, want 200", response.StatusCode)
		}
		var body struct {
			Results []struct {
				Result     json.RawMessage               `json:"result"`
				ErrorClass *contract.ParseItemErrorClass `json:"errorClass"`
			} `json:"results"`
		}
		decodeResponseBody(t, response, &body)
		if len(body.Results) != end-start {
			t.Fatalf("results = %d, want %d", len(body.Results), end-start)
		}
		for index, got := range body.Results {
			want := expected[start+index]
			t.Run(want.record.ID, func(t *testing.T) {
				if want.class != "" {
					if string(got.Result) != "null" || got.ErrorClass == nil || *got.ErrorClass != want.class {
						t.Fatalf("item = %s %v, want class %q", got.Result, got.ErrorClass, want.class)
					}
					return
				}
				if got.ErrorClass != nil {
					t.Fatalf("item error class = %q, want a result", *got.ErrorClass)
				}
				assertSameJSON(t, got.Result, []byte(want.record.Response.Body))
			})
		}
	}
}

func TestAdversarialParseBatchLimits(t *testing.T) {
	baseURL := startParityServer(t)
	client := &http.Client{Timeout: 30 * time.Second}
	batch := func(title string, count int) contract.BatchParseRequest {
		items := make([]contract.ParseRequest, count)
		for index := range items {
			items[index] = contract.ParseRequest{Title: title, Type: mediaTypePointer(contract.MediaTypeSeries)}
		}
		return contract.BatchParseRequest{Items: items}
	}

	t.Run("item count", func(t *testing.T) {
		assertHTTPStatus(t, client, baseURL, "/parse/batch", mustJSON(t, batch("a", parseBatchItemLimit)), http.StatusOK)
		assertHTTPStatus(t, client, baseURL, "/parse/batch", mustJSON(t, batch("a", parseBatchItemLimit+1)),
			http.StatusRequestEntityTooLarge)
	})

	t.Run("total characters", func(t *testing.T) {
		atLimit := batch(strings.Repeat("x", textLimit), parseBatchCharacterLimit/textLimit)
		assertHTTPStatus(t, client, baseURL, "/parse/batch", mustJSON(t, atLimit), http.StatusOK)
		atLimit.Items = append(atLimit.Items, batch("x", 1).Items...)
		assertHTTPStatus(t, client, baseURL, "/parse/batch", mustJSON(t, atLimit), http.StatusRequestEntityTooLarge)
	})

	t.Run("request body bytes", func(t *testing.T) {
		base := mustJSON(t, batch("a", 1))
		atLimit := base + strings.Repeat(" ", requestBodyLimit-len(base))
		assertHTTPStatus(t, client, baseURL, "/parse/batch", atLimit, http.StatusOK)
		assertHTTPStatus(t, client, baseURL, "/parse/batch", atLimit+" ", http.StatusRequestEntityTooLarge)
	})

	t.Run("oversized title fails only its item", func(t *testing.T) {
		request := batch(strings.Repeat("x", textLimit+1), 1)
		request.Items = append(request.Items, batch("Show.S01E02.1080p.WEB-DL-GROUP", 1).Items...)
		response := postJSON(t, client, baseURL+"/parse/batch", mustJSON(t, request))
		var body contract.BatchParseResponse
		decodeResponseBody(t, response, &body)
		if len(body.Results) != 2 || body.Results[0].Result != nil || body.Results[0].ErrorClass == nil ||
			*body.Results[0].ErrorClass != contract.ParseItemRequestLimit || body.Results[1].Result == nil {
			t.Fatalf("results = %+v", body.Results)
		}
	})

	t.Run("backtracking titles do not starve a sibling", func(t *testing.T) {
		hostile := string([]rune(strings.Repeat("[a-b]", textLimit))[:textLimit])
		request := batch(hostile, 4)
		request.Items = append(request.Items, batch("Show.S01E02.1080p.WEB-DL-GROUP", 1).Items...)
		response := postJSON(t, client, baseURL+"/parse/batch", mustJSON(t, request))
		var body contract.BatchParseResponse
		decodeResponseBody(t, response, &body)
		if len(body.Results) != 5 || body.Results[4].Result == nil || body.Results[4].Result.Episode == nil {
			t.Fatalf("results = %+v", body.Results)
		}
	})
}

func assertSameJSON(t *testing.T, got, want []byte) {
	t.Helper()
	gotValue, err := decodeJSON(got)
	if err != nil {
		t.Fatalf("decode got %q: %v", got, err)
	}
	wantValue, err := decodeJSON(want)
	if err != nil {
		t.Fatalf("decode want %q: %v", want, err)
	}
	if !reflect.DeepEqual(gotValue, wantValue) {
		t.Fatalf("JSON differs\ngot:  %s\nwant: %s", got, want)
	}
}
