package parity

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
)

var requiredProvenanceFields = []string{
	"sourceCommit",
	"dotnetRuntime",
	"container",
	"os",
	"culture",
	"globalizationMode",
	"timeZone",
	"configuration",
	"invocation",
}

func validateProvenance(provenance, pinned Provenance, exact bool) error {
	values := []string{
		provenance.SourceCommit,
		provenance.DotnetRuntime,
		provenance.Container,
		provenance.OS,
		provenance.Culture,
		provenance.GlobalizationMode,
		provenance.TimeZone,
		provenance.Configuration,
		provenance.Invocation,
	}
	for index, value := range values {
		if strings.TrimSpace(value) == "" {
			return fmt.Errorf("%s must be non-empty", requiredProvenanceFields[index])
		}
	}
	identity := strings.ToLower(strings.Join([]string{
		provenance.DotnetRuntime,
		provenance.Configuration,
		provenance.Invocation,
	}, " "))
	if !strings.Contains(identity, ".net") && !strings.Contains(identity, "dotnet") {
		return errors.New("expectation is not attributed to the legacy .NET oracle")
	}
	if strings.Contains(identity, "go-authored") || strings.Contains(identity, "go oracle") || strings.Contains(identity, "go1.") {
		return errors.New("expectation is Go-authored, which is forbidden")
	}
	if pinned.SourceCommit != "" {
		if provenance.SourceCommit != pinned.SourceCommit {
			return fmt.Errorf("sourceCommit %q does not match pinned oracle", provenance.SourceCommit)
		}
		pinnedDigest := imageDigest(pinned.Container)
		if pinnedDigest == "" || imageDigest(provenance.Container) != pinnedDigest {
			return errors.New("container digest does not match pinned oracle")
		}
		if exact && provenance != pinned {
			return errors.New("oracle provenance does not exactly match the manifest pin")
		}
		if !exact {
			if provenance.Culture != pinned.Culture || provenance.TimeZone != pinned.TimeZone {
				return errors.New("culture or timeZone does not match pinned oracle")
			}
			if !commonRuntimeVersion(provenance.DotnetRuntime, pinned.DotnetRuntime) {
				return errors.New("dotnetRuntime patch does not match pinned oracle")
			}
			if !hasAllFold(provenance.GlobalizationMode, "invariant") ||
				!hasAllFold(provenance.Configuration, "production", "parser", "1.0.0") ||
				!hasAllFold(provenance.Invocation, "dotnet", "parser.dll") ||
				!hasAllFold(provenance.OS, "linux") ||
				(!hasAllFold(provenance.OS, "amd64") && !hasAllFold(provenance.OS, "x64")) {
				return errors.New("provenance runtime environment does not match the pinned legacy oracle")
			}
		}
	}
	return nil
}

func commonRuntimeVersion(left, right string) bool {
	for _, leftField := range strings.FieldsFunc(left, func(r rune) bool {
		return (r < '0' || r > '9') && r != '.'
	}) {
		if strings.Count(leftField, ".") < 2 {
			continue
		}
		for _, rightField := range strings.FieldsFunc(right, func(r rune) bool {
			return (r < '0' || r > '9') && r != '.'
		}) {
			if leftField == rightField {
				return true
			}
		}
	}
	return false
}

func hasAllFold(value string, fragments ...string) bool {
	lower := strings.ToLower(value)
	for _, fragment := range fragments {
		if !strings.Contains(lower, strings.ToLower(fragment)) {
			return false
		}
	}
	return true
}

func imageDigest(container string) string {
	lower := strings.ToLower(container)
	index := strings.Index(lower, "sha256:")
	if index < 0 {
		return ""
	}
	digest := lower[index+len("sha256:"):]
	if len(digest) < sha256.Size*2 {
		return ""
	}
	digest = digest[:sha256.Size*2]
	if _, err := hex.DecodeString(digest); err != nil {
		return ""
	}
	return digest
}
