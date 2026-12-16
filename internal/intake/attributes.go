package intake

import (
	"encoding/json/v2"
	"math"
	"strconv"
	"strings"

	"github.com/UnitVectorY-Labs/remventory/internal/store"
)

type templateFieldPrompt struct {
	Key      string   `json:"key"`
	Label    string   `json:"label"`
	DataType string   `json:"data_type"`
	Options  []string `json:"options,omitempty"`
}

func enumFieldOptions(field store.FieldDefinition) []string {
	if field.DataType != "enum" || len(field.Config) == 0 {
		return nil
	}
	var cfg struct {
		Options []string `json:"options"`
	}
	if err := json.Unmarshal(field.Config, &cfg); err != nil {
		return nil
	}
	return cfg.Options
}

// buildTemplateFieldPrompts describes the template's registered fields for the
// vision model so it can suggest reviewable attribute values without inventing
// unregistered keys.
func buildTemplateFieldPrompts(fields []store.FieldDefinition, fieldKeys []string) []templateFieldPrompt {
	byKey := map[string]store.FieldDefinition{}
	for _, f := range fields {
		byKey[f.Key] = f
	}
	seen := map[string]bool{}
	out := []templateFieldPrompt{}
	for _, key := range fieldKeys {
		if key == "" || key == "title" || key == "links" || seen[key] {
			continue
		}
		f, ok := byKey[key]
		if !ok {
			continue
		}
		seen[key] = true
		out = append(out, templateFieldPrompt{
			Key:      f.Key,
			Label:    f.Label,
			DataType: f.DataType,
			Options:  enumFieldOptions(f),
		})
	}
	return out
}

// sanitizeSuggestedAttributes keeps only registered template field values that
// match their declared types. Enum values not yet in the approved list are
// preserved as trimmed strings so the review screen can offer an explicit
// vocabulary-expansion proposal before saving.
func sanitizeSuggestedAttributes(raw map[string]any, fields []store.FieldDefinition, fieldKeys []string) map[string]any {
	if len(raw) == 0 {
		return nil
	}
	allowed := map[string]bool{}
	for _, key := range fieldKeys {
		if key != "" && key != "title" && key != "links" {
			allowed[key] = true
		}
	}
	byKey := map[string]store.FieldDefinition{}
	for _, f := range fields {
		byKey[f.Key] = f
	}
	out := map[string]any{}
	for key, val := range raw {
		if val == nil || key == "title" || key == "links" {
			continue
		}
		if len(allowed) > 0 && !allowed[key] {
			continue
		}
		def, ok := byKey[key]
		if !ok {
			continue
		}
		switch def.DataType {
		case "text", "date":
			if s, ok := val.(string); ok {
				s = strings.TrimSpace(s)
				if s != "" {
					out[key] = s
				}
			}
		case "enum":
			if s, ok := val.(string); ok {
				s = strings.TrimSpace(s)
				if s == "" {
					continue
				}
				for _, opt := range enumFieldOptions(def) {
					if strings.EqualFold(opt, s) {
						s = opt
						break
					}
				}
				out[key] = s
			}
		case "number":
			switch n := val.(type) {
			case float64:
				if !math.IsNaN(n) && !math.IsInf(n, 0) {
					out[key] = n
				}
			case int:
				out[key] = float64(n)
			case string:
				if parsed, err := strconv.ParseFloat(strings.TrimSpace(n), 64); err == nil && !math.IsNaN(parsed) && !math.IsInf(parsed, 0) {
					out[key] = parsed
				}
			}
		case "boolean":
			switch b := val.(type) {
			case bool:
				out[key] = b
			case string:
				switch strings.ToLower(strings.TrimSpace(b)) {
				case "true", "yes":
					out[key] = true
				case "false", "no":
					out[key] = false
				}
			}
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}
