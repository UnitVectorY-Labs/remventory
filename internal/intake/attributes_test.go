package intake

import (
	"context"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/UnitVectorY-Labs/remventory/internal/config"
	"github.com/UnitVectorY-Labs/remventory/internal/store"
)

func TestBuildTemplateFieldPrompts(t *testing.T) {
	fields := []store.FieldDefinition{
		{Key: "title", Label: "Title", DataType: "text"},
		{Key: "links", Label: "Links", DataType: "links"},
		{Key: "brand", Label: "Brand", DataType: "enum", Config: jsontext.Value(`{"options":["Squishmallows","NeeDoh","RMS Dumplings"]}`)},
		{Key: "color", Label: "Color", DataType: "text"},
		{Key: "scented", Label: "Scented", DataType: "boolean"},
	}
	got := buildTemplateFieldPrompts(fields, []string{"title", "brand", "color", "brand", "links", "missing_key", "scented"})
	if len(got) != 3 {
		t.Fatalf("got %d fields, want 3: %+v", len(got), got)
	}
	if got[0].Key != "brand" || len(got[0].Options) != 3 || got[0].Options[1] != "NeeDoh" {
		t.Fatalf("unexpected brand prompt: %+v", got[0])
	}
	if got[1].Key != "color" || got[2].Key != "scented" {
		t.Fatalf("unexpected remaining prompts: %+v", got[1:])
	}
}

func TestSanitizeSuggestedAttributes(t *testing.T) {
	fields := []store.FieldDefinition{
		{Key: "title", Label: "Title", DataType: "text"},
		{Key: "brand", Label: "Brand", DataType: "enum", Config: jsontext.Value(`{"options":["Squishmallows","NeeDoh","RMS Dumplings"]}`)},
		{Key: "squish_style", Label: "Squish Style", DataType: "enum", Config: jsontext.Value(`{"options":["Plush","Dough / Stress Ball"]}`)},
		{Key: "color", Label: "Color", DataType: "text"},
		{Key: "scented", Label: "Scented", DataType: "boolean"},
		{Key: "quantity", Label: "Quantity", DataType: "number"},
		{Key: "location", Label: "Location", DataType: "text"},
	}
	raw := map[string]any{
		"title":        "Should be ignored",
		"brand":        "  needoh ",
		"squish_style": "Tabasquishy",
		"color":        "Blue",
		"scented":      "true",
		"quantity":     "2",
		"location":     "Shelf", // not in fieldKeys
		"unregistered": "ignored",
	}
	got := sanitizeSuggestedAttributes(raw, fields, []string{"brand", "squish_style", "color", "scented", "quantity"})
	if got["brand"] != "NeeDoh" {
		t.Fatalf("brand: got %v, want NeeDoh", got["brand"])
	}
	if got["squish_style"] != "Tabasquishy" {
		t.Fatalf("squish_style: got %v, want Tabasquishy (preserved for explicit enum approval)", got["squish_style"])
	}
	if got["color"] != "Blue" {
		t.Fatalf("color: got %v, want Blue", got["color"])
	}
	if got["scented"] != true {
		t.Fatalf("scented: got %v, want true", got["scented"])
	}
	if got["quantity"] != float64(2) {
		t.Fatalf("quantity: got %v, want 2", got["quantity"])
	}
	for _, excluded := range []string{"title", "location", "unregistered"} {
		if _, exists := got[excluded]; exists {
			t.Fatalf("expected %q to be excluded, got %+v", excluded, got)
		}
	}
}

func TestCompleteOmitsToolsWhenEmpty(t *testing.T) {
	var sawTools bool
	var sawSystemPrompt string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.UnmarshalRead(r.Body, &body); err != nil {
			t.Errorf("unmarshal request: %v", err)
		}
		_, sawTools = body["tools"]
		if msgs, ok := body["messages"].([]any); ok && len(msgs) > 0 {
			if first, ok := msgs[0].(map[string]any); ok {
				sawSystemPrompt, _ = first["content"].(string)
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":"{\"title\":\"Blue NeeDoh Nice Cube\",\"notes\":\"Translucent blue cube\",\"inferred\":{},\"suggested_attributes\":{\"brand\":\"NeeDoh\"},\"assessments\":[]}"}}]}`))
	}))
	defer srv.Close()

	svc := &Service{Config: config.Config{VisionModel: "test-vision", VisionBaseURL: srv.URL}}
	reply, err := svc.complete(context.Background(), []message{{Role: "system", Content: "No external catalogue providers"}}, nil)
	if err != nil {
		t.Fatalf("complete failed: %v", err)
	}
	if sawTools {
		t.Fatalf("expected tools to be omitted when definitions is empty")
	}
	if !strings.Contains(sawSystemPrompt, "No external catalogue providers") {
		t.Fatalf("unexpected system prompt: %q", sawSystemPrompt)
	}
	text, _ := reply.Content.(string)
	if !strings.Contains(text, "Blue NeeDoh Nice Cube") {
		t.Fatalf("unexpected reply: %q", text)
	}
}
