package contract

import (
	"encoding/json"
	"testing"
)

func TestValidateQualityTierRejectsExcludedSpatialTiers(t *testing.T) {
	for _, valid := range []string{"standard", "higher", "exhigh", "lossless", "hires", "jymaster"} {
		got, err := ValidateQualityTier(valid)
		if err != nil || got != valid {
			t.Fatalf("expected %s to pass, got=%s err=%v", valid, got, err)
		}
	}
	for _, excluded := range []string{"sky", "jyeffect", "dolby", ""} {
		if _, err := ValidateQualityTier(excluded); err == nil {
			t.Fatalf("expected %q to be rejected", excluded)
		}
	}
}

func TestResolvedStreamSerializesMatchingRustOriginTagShape(t *testing.T) {
	start := uint64(0)
	end := uint64(30000)
	stream := ResolvedAudioStream{
		URL:     "https://m8.music.126.net/sample.flac",
		Headers: []HeaderPair{{Name: "Referer", Value: "https://music.163.com/"}},
		OriginTag: SourceOriginTag{
			Kind:    "free_trial_preview",
			StartMs: &start,
			EndMs:   &end,
		},
	}
	raw, err := json.Marshal(stream)
	if err != nil {
		t.Fatalf("marshal failed: %v", err)
	}
	var parsed map[string]any
	if err := json.Unmarshal(raw, &parsed); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	origin, ok := parsed["origin_tag"].(map[string]any)
	if !ok || origin["kind"] != "free_trial_preview" {
		t.Fatalf("unexpected origin_tag payload: %v", parsed["origin_tag"])
	}
}
