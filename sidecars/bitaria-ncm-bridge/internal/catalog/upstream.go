package catalog

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"bitaria/ncm-bridge/internal/contract"
	"bitaria/ncm-bridge/internal/gateway"
	"bitaria/ncm-bridge/internal/rpc"
	"github.com/go-musicfox/netease-music/util"
)

const (
	defaultMainOrigin      = "https://music.163.com"
	defaultInterfaceOrigin = "https://interface3.music.163.com"
	defaultClientLogOrigin = "https://clientlogusf.music.163.com"

	pathSearch         = "/weapi/cloudsearch/get/web"
	pathAccountInfo    = "/weapi/nuser/account/get"
	pathUserPlaylists  = "/weapi/user/playlist"
	pathPlaylistDetail = "/api/v6/playlist/detail"
	pathSongDetail     = "/weapi/v3/song/detail"
	pathDailyRecommend = "/weapi/v3/discovery/recommend/songs"
	pathPersonalFM     = "/weapi/v1/radio/get"
	pathScrobble       = "/weapi/feedback/weblog"
	pathUserCloud      = "/weapi/v1/cloud/get"
	pathDjProgram      = "/weapi/dj/program/byradio"
	pathLyricV1        = "/eapi/song/lyric/v1"
	pathLyricV1EapiKey = "/api/song/lyric/v1"
	pathLyricLegacy    = "/api/song/lyric"
	pathCloudLyric     = "/eapi/cloud/lyric/get"
)

var neteaseGlobalMu sync.Mutex

type upstreamCaller interface {
	search(ctx context.Context, keywords, categoryType string, limit, offset uint32) ([]byte, error)
	accountInfo(ctx context.Context) ([]byte, error)
	userPlaylists(ctx context.Context, uid string, limit, offset uint32) ([]byte, error)
	playlistDetail(ctx context.Context, id string) ([]byte, error)
	songDetail(ctx context.Context, ids []string) ([]byte, error)
	recommendSongs(ctx context.Context) ([]byte, error)
	personalFM(ctx context.Context) ([]byte, error)
	scrobble(ctx context.Context, id, sourceID string, playedSeconds int64) ([]byte, error)
	userCloud(ctx context.Context, limit, offset uint32) ([]byte, error)
	djProgram(ctx context.Context, radioID string, limit, offset uint32) ([]byte, error)
	lyricV1(ctx context.Context, id string) ([]byte, error)
	lyricLegacy(ctx context.Context, id string) ([]byte, error)
	cloudLyric(ctx context.Context, songID, userID string) ([]byte, error)
}

func lyricV1FormParams(id string) map[string]string {
	return map[string]string{
		"id":  id,
		"cp":  "false",
		"tv":  "0",
		"lv":  "0",
		"rv":  "0",
		"kv":  "0",
		"yv":  "1",
		"ytv": "1",
		"yrv": "1",
	}
}

func buildSongDetailParams(ids []string) (string, string) {
	type idItem struct {
		ID string `json:"id"`
	}
	items := make([]idItem, 0, len(ids))
	for _, id := range ids {
		items = append(items, idItem{ID: id})
	}
	encoded, _ := json.Marshal(items)
	return string(encoded), "[" + strings.Join(ids, ",") + "]"
}

func buildScrobbleLogsJSON(id, sourceID string, playedSeconds int64) string {
	logs := []map[string]any{
		{
			"action": "play",
			"json": map[string]any{
				"download": 0,
				"end":      "playend",
				"id":       id,
				"sourceId": sourceID,
				"time":     playedSeconds,
				"type":     "song",
				"wifi":     1,
				"source":   "list",
			},
		},
	}
	encoded, _ := json.Marshal(logs)
	return string(encoded)
}

type defaultNeteaseUpstream struct {
	jar *gateway.SessionCookieJar
}

func (u *defaultNeteaseUpstream) bindJar() {
	if u.jar != nil {
		util.SetGlobalCookieJar(u.jar)
	}
}

func (u *defaultNeteaseUpstream) runWithJar(fn func() (float64, []byte)) ([]byte, error) {
	neteaseGlobalMu.Lock()
	u.bindJar()
	code, body := fn()
	neteaseGlobalMu.Unlock()
	if err := gateway.InspectUpstreamResponse(code, body); err != nil {
		return nil, err
	}
	return body, nil
}

func (u *defaultNeteaseUpstream) search(
	_ context.Context,
	keywords string,
	categoryType string,
	limit uint32,
	offset uint32,
) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{Crypto: "weapi"}
		data := map[string]string{
			"s":      keywords,
			"type":   categoryType,
			"limit":  formatUint32(limit),
			"offset": formatUint32(offset),
		}
		target := defaultMainOrigin + "/api/cloudsearch/pc"
		code, body, _ := util.CreateRequest(http.MethodPost, target, data, opts)
		return code, body
	})
}

func (u *defaultNeteaseUpstream) accountInfo(_ context.Context) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{Crypto: "weapi"}
		target := defaultMainOrigin + "/api/nuser/account/get"
		code, body, _ := util.CreateRequest(http.MethodPost, target, map[string]string{}, opts)
		return code, body
	})
}

func (u *defaultNeteaseUpstream) userPlaylists(
	_ context.Context,
	uid string,
	limit uint32,
	offset uint32,
) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{Crypto: "weapi"}
		data := map[string]string{
			"uid":    uid,
			"limit":  formatUint32(limit),
			"offset": formatUint32(offset),
		}
		target := defaultMainOrigin + pathUserPlaylists
		code, body, _ := util.CreateRequest(http.MethodPost, target, data, opts)
		return code, body
	})
}

func (u *defaultNeteaseUpstream) playlistDetail(_ context.Context, id string) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{Crypto: "weapi"}
		data := map[string]string{
			"id": id,
			"n":  "100000",
			"s":  "8",
		}
		target := defaultMainOrigin + pathPlaylistDetail
		code, body, _ := util.CreateRequest(http.MethodPost, target, data, opts)
		return code, body
	})
}

func (u *defaultNeteaseUpstream) songDetail(_ context.Context, ids []string) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{
			Crypto:  "weapi",
			Cookies: []*http.Cookie{{Name: "os", Value: "pc"}},
		}
		cJSON, idsBracket := buildSongDetailParams(ids)
		data := map[string]string{
			"c":   cJSON,
			"ids": idsBracket,
		}
		target := defaultMainOrigin + pathSongDetail
		code, body, _ := util.CreateRequest(http.MethodPost, target, data, opts)
		return code, body
	})
}

func (u *defaultNeteaseUpstream) recommendSongs(_ context.Context) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{
			Crypto:  "weapi",
			Cookies: []*http.Cookie{{Name: "os", Value: "ios"}},
		}
		target := defaultMainOrigin + "/api/v3/discovery/recommend/songs"
		code, body, _ := util.CreateRequest(http.MethodPost, target, map[string]string{}, opts)
		return code, body
	})
}

func (u *defaultNeteaseUpstream) personalFM(_ context.Context) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{Crypto: "weapi"}
		target := defaultMainOrigin + pathPersonalFM
		code, body, _ := util.CreateRequest(http.MethodPost, target, map[string]string{}, opts)
		return code, body
	})
}

func (u *defaultNeteaseUpstream) scrobble(
	_ context.Context,
	id string,
	sourceID string,
	playedSeconds int64,
) ([]byte, error) {
	csrfToken := util.GetCsrfToken(u.jar)
	data := map[string]any{
		"logs":       buildScrobbleLogsJSON(id, sourceID, playedSeconds),
		"csrf_token": csrfToken,
	}
	target := defaultClientLogOrigin + pathScrobble + "?csrf_token=" + csrfToken
	var (
		code    float64
		body    []byte
		callErr error
	)
	if u.jar != nil {
		code, body, callErr = util.CallWeapi(target, data, u.jar)
	} else {
		neteaseGlobalMu.Lock()
		u.bindJar()
		code, body, callErr = util.CallWeapi(target, data)
		neteaseGlobalMu.Unlock()
	}
	if len(body) > 0 {
		if err := gateway.InspectUpstreamResponse(code, body); err != nil {
			return nil, err
		}
		return body, nil
	}
	if callErr != nil {
		return nil, rpc.NewErrorf(
			contract.ErrCodeUpstreamInvalidResponse,
			"upstream scrobble request failed: %v",
			callErr,
		)
	}
	if err := gateway.InspectUpstreamResponse(code, body); err != nil {
		return nil, err
	}
	return body, nil
}

func (u *defaultNeteaseUpstream) userCloud(
	_ context.Context,
	limit uint32,
	offset uint32,
) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{
			Crypto:  "weapi",
			Cookies: []*http.Cookie{{Name: "os", Value: "pc"}},
		}
		data := map[string]string{
			"limit":  formatUint32(limit),
			"offset": formatUint32(offset),
		}
		target := defaultMainOrigin + pathUserCloud
		code, body, _ := util.CreateRequest(http.MethodPost, target, data, opts)
		return code, body
	})
}

func (u *defaultNeteaseUpstream) djProgram(
	_ context.Context,
	radioID string,
	limit uint32,
	offset uint32,
) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{Crypto: "weapi"}
		data := map[string]string{
			"radioId": radioID,
			"limit":   formatUint32(limit),
			"offset":  formatUint32(offset),
			"asc":     "",
		}
		target := defaultMainOrigin + pathDjProgram
		code, body, _ := util.CreateRequest(http.MethodPost, target, data, opts)
		return code, body
	})
}

func (u *defaultNeteaseUpstream) lyricV1(_ context.Context, id string) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{
			Crypto: "eapi",
			Url:    pathLyricV1EapiKey,
		}
		data := lyricV1FormParams(id)
		target := defaultInterfaceOrigin + pathLyricV1
		code, body, _ := util.CreateRequest(http.MethodPost, target, data, opts)
		return code, body
	})
}

func (u *defaultNeteaseUpstream) lyricLegacy(_ context.Context, id string) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{
			Crypto:  "weapi",
			Cookies: []*http.Cookie{{Name: "os", Value: "pc"}},
		}
		data := map[string]string{
			"id": id,
			"lv": "-1",
			"kv": "-1",
			"tv": "-1",
		}
		target := defaultMainOrigin + pathLyricLegacy
		code, body, _ := util.CreateRequest(http.MethodPost, target, data, opts)
		return code, body
	})
}

func (u *defaultNeteaseUpstream) cloudLyric(
	_ context.Context,
	songID string,
	userID string,
) ([]byte, error) {
	return u.runWithJar(func() (float64, []byte) {
		opts := &util.Options{
			Crypto: "eapi",
			Url:    "/api/cloud/lyric/get",
		}
		data := map[string]string{
			"userId": userID,
			"songId": songID,
			"lv":     "-1",
			"kv":     "-1",
		}
		target := defaultMainOrigin + pathCloudLyric
		code, body, _ := util.CreateRequest(http.MethodPost, target, data, opts)
		return code, body
	})
}

type httpUpstream struct {
	baseURL string
	client  *http.Client
	jar     *gateway.SessionCookieJar
}

func newHTTPUpstream(
	baseURL string,
	customClient *http.Client,
	rt http.RoundTripper,
	jar *gateway.SessionCookieJar,
) *httpUpstream {
	var cli http.Client
	if customClient != nil {
		cli = *customClient
	}
	if rt != nil {
		cli.Transport = rt
	}
	if cli.Jar == nil && jar != nil {
		cli.Jar = jar
	}
	if cli.Timeout <= 0 {
		cli.Timeout = 15 * time.Second
	}
	return &httpUpstream{
		baseURL: strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		client:  &cli,
		jar:     jar,
	}
}

func (u *httpUpstream) endpointURL(defaultOrigin, endpointPath string) string {
	if u.baseURL != "" {
		return u.baseURL + endpointPath
	}
	return defaultOrigin + endpointPath
}

func (u *httpUpstream) postForm(
	ctx context.Context,
	defaultOrigin string,
	endpointPath string,
	form map[string]string,
) ([]byte, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	values := url.Values{}
	for k, v := range form {
		values.Set(k, v)
	}
	target := u.endpointURL(defaultOrigin, endpointPath)
	req, err := http.NewRequestWithContext(
		ctx,
		http.MethodPost,
		target,
		strings.NewReader(values.Encode()),
	)
	if err != nil {
		return nil, rpc.NewErrorf(
			contract.ErrCodeInternalError,
			"failed to build upstream request: %v",
			err,
		)
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Referer", defaultMainOrigin)

	resp, err := u.client.Do(req)
	if err != nil {
		return nil, rpc.NewErrorf(
			contract.ErrCodeUpstreamInvalidResponse,
			"upstream transport error: %v",
			err,
		)
	}
	defer resp.Body.Close()

	body, readErr := io.ReadAll(resp.Body)
	if readErr != nil {
		return nil, rpc.NewErrorf(
			contract.ErrCodeUpstreamInvalidResponse,
			"failed to read upstream response: %v",
			readErr,
		)
	}
	if err := gateway.InspectUpstreamResponse(float64(resp.StatusCode), body); err != nil {
		return nil, err
	}
	return body, nil
}

func (u *httpUpstream) search(
	ctx context.Context,
	keywords string,
	categoryType string,
	limit uint32,
	offset uint32,
) ([]byte, error) {
	return u.postForm(ctx, defaultMainOrigin, pathSearch, map[string]string{
		"s":      keywords,
		"type":   categoryType,
		"limit":  formatUint32(limit),
		"offset": formatUint32(offset),
	})
}

func (u *httpUpstream) accountInfo(ctx context.Context) ([]byte, error) {
	return u.postForm(ctx, defaultMainOrigin, pathAccountInfo, nil)
}

func (u *httpUpstream) userPlaylists(
	ctx context.Context,
	uid string,
	limit uint32,
	offset uint32,
) ([]byte, error) {
	return u.postForm(ctx, defaultMainOrigin, pathUserPlaylists, map[string]string{
		"uid":    uid,
		"limit":  formatUint32(limit),
		"offset": formatUint32(offset),
	})
}

func (u *httpUpstream) playlistDetail(ctx context.Context, id string) ([]byte, error) {
	return u.postForm(ctx, defaultMainOrigin, pathPlaylistDetail, map[string]string{
		"id": id,
		"n":  "100000",
		"s":  "8",
	})
}

func (u *httpUpstream) songDetail(ctx context.Context, ids []string) ([]byte, error) {
	cJSON, idsBracket := buildSongDetailParams(ids)
	return u.postForm(ctx, defaultMainOrigin, pathSongDetail, map[string]string{
		"c":   cJSON,
		"ids": idsBracket,
	})
}

func (u *httpUpstream) recommendSongs(ctx context.Context) ([]byte, error) {
	return u.postForm(ctx, defaultMainOrigin, pathDailyRecommend, nil)
}

func (u *httpUpstream) personalFM(ctx context.Context) ([]byte, error) {
	return u.postForm(ctx, defaultMainOrigin, pathPersonalFM, nil)
}

func (u *httpUpstream) scrobble(
	ctx context.Context,
	id string,
	sourceID string,
	playedSeconds int64,
) ([]byte, error) {
	return u.postForm(ctx, defaultClientLogOrigin, pathScrobble, map[string]string{
		"logs": buildScrobbleLogsJSON(id, sourceID, playedSeconds),
	})
}

func (u *httpUpstream) userCloud(
	ctx context.Context,
	limit uint32,
	offset uint32,
) ([]byte, error) {
	return u.postForm(ctx, defaultMainOrigin, pathUserCloud, map[string]string{
		"limit":  formatUint32(limit),
		"offset": formatUint32(offset),
	})
}

func (u *httpUpstream) djProgram(
	ctx context.Context,
	radioID string,
	limit uint32,
	offset uint32,
) ([]byte, error) {
	return u.postForm(ctx, defaultMainOrigin, pathDjProgram, map[string]string{
		"radioId": radioID,
		"limit":   formatUint32(limit),
		"offset":  formatUint32(offset),
		"asc":     "",
	})
}

func (u *httpUpstream) lyricV1(ctx context.Context, id string) ([]byte, error) {
	return u.postForm(ctx, defaultInterfaceOrigin, pathLyricV1, lyricV1FormParams(id))
}

func (u *httpUpstream) lyricLegacy(ctx context.Context, id string) ([]byte, error) {
	return u.postForm(ctx, defaultMainOrigin, pathLyricLegacy, map[string]string{
		"id": id,
		"lv": "-1",
		"kv": "-1",
		"tv": "-1",
	})
}

func (u *httpUpstream) cloudLyric(
	ctx context.Context,
	songID string,
	userID string,
) ([]byte, error) {
	return u.postForm(ctx, defaultMainOrigin, pathCloudLyric, map[string]string{
		"userId": userID,
		"songId": songID,
		"lv":     "-1",
		"kv":     "-1",
	})
}

func formatUint32(v uint32) string {
	return strconv.FormatUint(uint64(v), 10)
}
