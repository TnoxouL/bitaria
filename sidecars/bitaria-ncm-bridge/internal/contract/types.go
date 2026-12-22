package contract

import (
	"encoding/json"
	"errors"
	"strings"
)

const (
	JsonRpcVersion          = "2.0"
	ProviderProtocolVersion = uint32(1)
	NeteaseProviderID       = "netease"

	ErrCodeParseError              = -32700
	ErrCodeInvalidRequest          = -32600
	ErrCodeMethodNotFound          = -32601
	ErrCodeInvalidParams           = -32602
	ErrCodeInternalError           = -32603
	ErrCodeNeedLogin               = -32001
	ErrCodeRateLimited             = -32002
	ErrCodeUpstreamInvalidResponse = -32003
	ErrCodeUnsupportedQualityTier  = -32004
	ErrCodeStreamUnavailable       = -32005
)

type JsonRpcRequest struct {
	JsonRpc string          `json:"jsonrpc"`
	ID      uint64          `json:"id"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type JsonRpcErrorPayload struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data,omitempty"`
}

type JsonRpcResponse struct {
	JsonRpc string               `json:"jsonrpc"`
	ID      uint64               `json:"id"`
	Result  any                  `json:"result,omitempty"`
	Error   *JsonRpcErrorPayload `json:"error,omitempty"`
}

type ProviderHandshake struct {
	ProviderID      string   `json:"provider_id"`
	DisplayName     string   `json:"display_name"`
	ProtocolVersion uint32   `json:"protocol_version"`
	Capabilities    []string `json:"capabilities"`
}

type AuthSessionStatus struct {
	LoggedIn  bool    `json:"logged_in"`
	UserID    *int64  `json:"user_id"`
	Nickname  *string `json:"nickname"`
	AvatarURL *string `json:"avatar_url"`
	VipType   *int32  `json:"vip_type"`
}

type QrLoginTicket struct {
	UniKey string `json:"unikey"`
	QrURL  string `json:"qr_url"`
}

type QrPollState struct {
	Status         string  `json:"status"`
	Nickname       *string `json:"nickname,omitempty"`
	CookieSnapshot string  `json:"cookie_snapshot,omitempty"`
}

type TrackSummary struct {
	ID         string   `json:"id"`
	ProviderID string   `json:"provider_id"`
	Title      string   `json:"title"`
	Artists    []string `json:"artists"`
	Album      string   `json:"album"`
	CoverURL   *string  `json:"cover_url"`
	DurationMs *uint64  `json:"duration_ms"`
	IsCloud    bool     `json:"is_cloud"`
	IsPodcast  bool     `json:"is_podcast"`
}

type PlaylistSummary struct {
	ID          string  `json:"id"`
	Title       string  `json:"title"`
	CoverURL    *string `json:"cover_url"`
	TrackCount  uint32  `json:"track_count"`
	CreatorName *string `json:"creator_name"`
}

type PlaylistDetail struct {
	Summary PlaylistSummary `json:"summary"`
	Tracks  []TrackSummary  `json:"tracks"`
}

type SearchPage struct {
	Tracks    []TrackSummary    `json:"tracks"`
	Playlists []PlaylistSummary `json:"playlists"`
	Total     uint32            `json:"total"`
	HasMore   bool              `json:"has_more"`
}

type LyricBundle struct {
	OriginalLrc       string  `json:"original_lrc"`
	TranslatedLrc     *string `json:"translated_lrc"`
	RomanizedLrc      *string `json:"romanized_lrc"`
	WordByWordYrc     *string `json:"word_by_word_yrc"`
	WordTranslatedLrc *string `json:"word_translated_lrc"`
}

type HeaderPair struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type SourceOriginTag struct {
	Kind    string  `json:"kind"`
	StartMs *uint64 `json:"start_ms,omitempty"`
	EndMs   *uint64 `json:"end_ms,omitempty"`
}

type ResolvedAudioStream struct {
	URL                string          `json:"url"`
	Headers            []HeaderPair    `json:"headers"`
	ContainerHint      *string         `json:"container_hint"`
	DeclaredBitrateBps *uint32         `json:"declared_bitrate_bps"`
	SizeBytes          *uint64         `json:"size_bytes"`
	ExpiresAtUnixMs    *uint64         `json:"expires_at_unix_ms"`
	OriginTag          SourceOriginTag `json:"origin_tag"`
}

func ValidateQualityTier(level string) (string, error) {
	cleaned := strings.TrimSpace(level)
	switch cleaned {
	case "standard", "higher", "exhigh", "lossless", "hires", "jymaster":
		return cleaned, nil
	default:
		return "", errors.New("unsupported or excluded audio quality tier: " + cleaned)
	}
}
