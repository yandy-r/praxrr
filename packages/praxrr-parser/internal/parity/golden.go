// Package parity loads and compares the immutable response corpus captured from
// the retired .NET parser.
package parity

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
)

const manifestName = "manifest.json"

// Provenance identifies the legacy oracle which authored an expectation.
type Provenance struct {
	SourceCommit      string `json:"sourceCommit"`
	DotnetRuntime     string `json:"dotnetRuntime"`
	Container         string `json:"container"`
	OS                string `json:"os"`
	Culture           string `json:"culture"`
	GlobalizationMode string `json:"globalizationMode"`
	TimeZone          string `json:"timeZone"`
	Configuration     string `json:"configuration"`
	Invocation        string `json:"invocation"`
}

// Request is the exact request sent to the legacy oracle.
type Request struct {
	Method  string            `json:"method"`
	Path    string            `json:"path"`
	Headers map[string]string `json:"headers"`
	Body    string            `json:"body"`
}

// Response is an observed HTTP response. DecodedBody is populated only when
// that field was present in the golden record.
type Response struct {
	Status         int
	Headers        map[string]string
	Body           string
	DecodedBody    json.RawMessage
	HasDecodedBody bool
}

// Record is one immutable oracle observation.
type Record struct {
	Category   string
	ID         string
	Notes      string
	Provenance Provenance
	Request    Request
	Response   Response
	SourceFile string
	SourceLine int
}

// Corpus contains a validated manifest and every JSONL observation in its
// directory. Returned slices and maps are independent of decoder buffers.
type Corpus struct {
	Records                 []Record
	SelectedResponseHeaders []string
	ExcludedResponseHeaders []string
	Oracle                  Provenance
}

type manifest struct {
	SchemaVersion           int               `json:"schemaVersion"`
	Oracle                  Provenance        `json:"oracle"`
	SelectedResponseHeaders []string          `json:"selectedResponseHeaders"`
	ExcludedResponseHeaders []string          `json:"excludedResponseHeaders"`
	Fixtures                []json.RawMessage `json:"fixtures"`
}

type wireRecord struct {
	Category   string          `json:"category"`
	ID         string          `json:"id"`
	Notes      string          `json:"notes"`
	Oracle     json.RawMessage `json:"oracle"`
	Provenance json.RawMessage `json:"provenance"`
	Request    json.RawMessage `json:"request"`
	Response   json.RawMessage `json:"response"`
}

type wireResponse struct {
	Status      *int              `json:"status"`
	Headers     map[string]string `json:"headers"`
	Body        *string           `json:"body"`
	DecodedBody json.RawMessage   `json:"decodedBody"`
}

// Load reads manifest.json and all JSONL files in dir. It rejects malformed
// records, duplicate IDs, incomplete provenance, provenance not pinned to the
// manifest's legacy .NET oracle, and expectations attributed to Go.
func Load(dir string) (*Corpus, error) {
	manifestPath := filepath.Join(dir, manifestName)
	manifestBytes, err := os.ReadFile(manifestPath)
	if err != nil {
		return nil, fmt.Errorf("read golden manifest: %w", err)
	}

	var m manifest
	if err := decodeStrict(manifestBytes, &m); err != nil {
		return nil, fmt.Errorf("decode golden manifest: %w", err)
	}
	if m.SchemaVersion != 1 {
		return nil, fmt.Errorf("golden manifest schemaVersion must be 1, got %d", m.SchemaVersion)
	}
	if err := validateProvenance(m.Oracle, Provenance{}, false); err != nil {
		return nil, fmt.Errorf("golden manifest oracle: %w", err)
	}
	selected, err := validateHeaderPolicy(m.SelectedResponseHeaders, "selectedResponseHeaders")
	if err != nil {
		return nil, err
	}
	excluded, err := validateHeaderPolicy(m.ExcludedResponseHeaders, "excludedResponseHeaders")
	if err != nil {
		return nil, err
	}
	for _, name := range selected {
		if contains(excluded, name) {
			return nil, fmt.Errorf("response header %q cannot be both selected and excluded", name)
		}
	}

	paths, err := filepath.Glob(filepath.Join(dir, "*.jsonl"))
	if err != nil {
		return nil, fmt.Errorf("list golden records: %w", err)
	}
	if len(paths) == 0 {
		return nil, errors.New("golden corpus contains no JSONL files")
	}
	sort.Strings(paths)

	corpus := &Corpus{
		SelectedResponseHeaders: append([]string(nil), selected...),
		ExcludedResponseHeaders: append([]string(nil), excluded...),
		Oracle:                  m.Oracle,
	}
	ids := make(map[string]string)
	for _, path := range paths {
		if err := loadJSONL(path, m.Oracle, selected, ids, &corpus.Records); err != nil {
			return nil, err
		}
	}
	return corpus, nil
}

func loadJSONL(path string, pinned Provenance, selected []string, ids map[string]string, records *[]Record) error {
	file, err := os.Open(path)
	if err != nil {
		return fmt.Errorf("open golden records %s: %w", filepath.Base(path), err)
	}
	defer func() { _ = file.Close() }()

	scanner := bufio.NewScanner(file)
	scanner.Buffer(make([]byte, 64*1024), 8*1024*1024)
	for line := 1; scanner.Scan(); line++ {
		if len(bytes.TrimSpace(scanner.Bytes())) == 0 {
			return fmt.Errorf("%s:%d: blank lines are not allowed", filepath.Base(path), line)
		}
		record, err := decodeRecord(scanner.Bytes(), pinned, selected)
		if err != nil {
			return fmt.Errorf("%s:%d: %w", filepath.Base(path), line, err)
		}
		location := fmt.Sprintf("%s:%d", filepath.Base(path), line)
		if previous, exists := ids[record.ID]; exists {
			return fmt.Errorf("%s: duplicate golden id %q (first at %s)", location, record.ID, previous)
		}
		ids[record.ID] = location
		record.SourceFile = filepath.Base(path)
		record.SourceLine = line
		*records = append(*records, record)
	}
	if err := scanner.Err(); err != nil {
		return fmt.Errorf("scan golden records %s: %w", filepath.Base(path), err)
	}
	return nil
}

func decodeRecord(data []byte, pinned Provenance, selected []string) (Record, error) {
	var wire wireRecord
	if err := decodeStrict(data, &wire); err != nil {
		return Record{}, fmt.Errorf("decode record: %w", err)
	}
	if strings.TrimSpace(wire.ID) == "" || strings.TrimSpace(wire.Category) == "" {
		return Record{}, errors.New("record id and category must be non-empty")
	}

	provenanceRaw, oracleForm, err := selectProvenance(wire.Oracle, wire.Provenance)
	if err != nil {
		return Record{}, err
	}
	var provenance Provenance
	if err := decodeStrict(provenanceRaw, &provenance); err != nil {
		return Record{}, fmt.Errorf("decode provenance: %w", err)
	}
	if err := validateProvenance(provenance, pinned, oracleForm); err != nil {
		return Record{}, fmt.Errorf("invalid provenance: %w", err)
	}

	var request Request
	if len(wire.Request) == 0 || bytes.Equal(wire.Request, []byte("null")) {
		return Record{}, errors.New("request is required")
	}
	if err := decodeStrict(wire.Request, &request); err != nil {
		return Record{}, fmt.Errorf("decode request: %w", err)
	}
	if err := validateRequest(request); err != nil {
		return Record{}, err
	}

	response, err := decodeResponse(wire.Response, selected)
	if err != nil {
		return Record{}, err
	}
	return Record{
		Category:   wire.Category,
		ID:         wire.ID,
		Notes:      wire.Notes,
		Provenance: provenance,
		Request:    request,
		Response:   response,
	}, nil
}

func selectProvenance(oracle, provenance json.RawMessage) (json.RawMessage, bool, error) {
	hasOracle := len(oracle) != 0 && !bytes.Equal(oracle, []byte("null"))
	hasProvenance := len(provenance) != 0 && !bytes.Equal(provenance, []byte("null"))
	if hasOracle == hasProvenance {
		return nil, false, errors.New("record must contain exactly one of oracle or provenance")
	}
	if hasOracle {
		return oracle, true, nil
	}
	return provenance, false, nil
}

func decodeResponse(raw json.RawMessage, selected []string) (Response, error) {
	if len(raw) == 0 || bytes.Equal(raw, []byte("null")) {
		return Response{}, errors.New("captured response is required")
	}
	var wire wireResponse
	if err := decodeStrict(raw, &wire); err != nil {
		return Response{}, fmt.Errorf("decode response: %w", err)
	}
	if wire.Status == nil || *wire.Status < 100 || *wire.Status > 599 {
		return Response{}, errors.New("response status must be an HTTP status integer")
	}
	if wire.Headers == nil {
		return Response{}, errors.New("response headers field is required")
	}
	if wire.Body == nil {
		return Response{}, errors.New("response body field is required")
	}
	if err := validateHeaders(wire.Headers, "response headers"); err != nil {
		return Response{}, err
	}
	for name := range wire.Headers {
		if !contains(selected, name) {
			return Response{}, fmt.Errorf("response records unselected header %q", name)
		}
	}

	hasDecoded := wire.DecodedBody != nil
	if hasDecoded {
		decoded, err := decodeJSON(wire.DecodedBody)
		if err != nil {
			return Response{}, fmt.Errorf("decodedBody is invalid JSON: %w", err)
		}
		bodyDecoded, err := decodeJSON([]byte(*wire.Body))
		if err != nil {
			return Response{}, fmt.Errorf("body with decodedBody is invalid JSON: %w", err)
		}
		if !reflect.DeepEqual(decoded, bodyDecoded) {
			return Response{}, errors.New("decodedBody does not match response body semantics")
		}
	}
	return Response{
		Status:         *wire.Status,
		Headers:        cloneMap(wire.Headers),
		Body:           *wire.Body,
		DecodedBody:    append(json.RawMessage(nil), wire.DecodedBody...),
		HasDecodedBody: hasDecoded,
	}, nil
}

func validateRequest(request Request) error {
	if request.Method != "GET" && request.Method != "POST" {
		return fmt.Errorf("request method must be GET or POST, got %q", request.Method)
	}
	if !strings.HasPrefix(request.Path, "/") || strings.HasPrefix(request.Path, "//") {
		return fmt.Errorf("request path must be origin-relative, got %q", request.Path)
	}
	if request.Headers == nil {
		return errors.New("request headers field is required")
	}
	return validateHeaders(request.Headers, "request headers")
}

func validateHeaders(headers map[string]string, location string) error {
	for name := range headers {
		if name == "" || name != strings.ToLower(name) {
			return fmt.Errorf("%s must use non-empty lowercase names, got %q", location, name)
		}
	}
	return nil
}

func validateHeaderPolicy(headers []string, location string) ([]string, error) {
	if headers == nil {
		return nil, fmt.Errorf("%s is required", location)
	}
	seen := make(map[string]struct{}, len(headers))
	result := make([]string, len(headers))
	for index, name := range headers {
		if name == "" || name != strings.ToLower(name) {
			return nil, fmt.Errorf("%s[%d] must be a non-empty lowercase header name", location, index)
		}
		if _, exists := seen[name]; exists {
			return nil, fmt.Errorf("%s contains duplicate header %q", location, name)
		}
		seen[name] = struct{}{}
		result[index] = name
	}
	return result, nil
}
