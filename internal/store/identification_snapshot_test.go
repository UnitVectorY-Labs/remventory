package store

import "testing"

func TestIdentificationResultSnapshotStableAndSensitiveToChanges(t *testing.T) {
	result := IdentificationResult{Inferred: map[string]any{
		"artist": "Artist", "title": "Album", "format": "Vinyl", "year": "2024",
		"nested": map[string]any{"one": 1, "two": 2, "three": 3},
	}}
	want, err := identificationResultSnapshot(result)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 100; i++ {
		got, err := identificationResultSnapshot(result)
		if err != nil || got != want {
			t.Fatalf("unchanged result produced a different snapshot: %q, %v", got, err)
		}
	}
	result.Inferred["title"] = "Different album"
	got, err := identificationResultSnapshot(result)
	if err != nil || got == want {
		t.Fatalf("changed result did not produce a different snapshot: %q, %v", got, err)
	}
}
