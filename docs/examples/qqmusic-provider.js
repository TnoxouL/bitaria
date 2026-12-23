const QQ_API_URL = "https://u.y.qq.com/cgi-bin/musicu.fcg";
const QQ_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function qqHeaders(extra) {
  const headers = {
    Referer: "https://y.qq.com/",
    Origin: "https://y.qq.com",
    "User-Agent": QQ_UA,
  };
  const cookie = (host.secretGet() || "").trim();
  if (cookie) {
    headers.Cookie = cookie;
  }
  if (extra) {
    for (const key of Object.keys(extra)) {
      headers[key] = extra[key];
    }
  }
  return headers;
}

function extractUin(cookie) {
  if (!cookie) return "0";
  const match = cookie.match(/(?:^|;\s*)(?:uin|o_cookie|wxuin)=o?(\d+)/i);
  return match && match[1] ? match[1] : "0";
}

function postMusicu(payload) {
  const raw = host.httpRequest(
    JSON.stringify({
      url: QQ_API_URL,
      method: "POST",
      headers: qqHeaders({ "Content-Type": "application/json;charset=utf-8" }),
      body: JSON.stringify(payload),
    }),
  );
  const resp = JSON.parse(raw);
  if (resp.error) {
    throw new Error("QQ 音乐网络请求失败: " + resp.error);
  }
  if (resp.status >= 400) {
    throw new Error("QQ 音乐接口返回异常状态码: " + resp.status);
  }
  return JSON.parse(resp.body);
}

function inferContainerAndBitrate(purl) {
  const low = purl.toLowerCase();
  if (low.includes(".flac")) {
    return { container: "flac", bitrate: 1000000 };
  }
  if (low.includes(".mp3")) {
    return { container: "mp3", bitrate: 320000 };
  }
  return { container: "m4a", bitrate: 128000 };
}

function requestVkey(mid, uin, filename) {
  const param = {
    guid: "9244517832",
    songmid: [mid],
    songtype: [0],
    uin: uin,
    loginflag: 1,
    platform: "20",
  };
  if (filename) {
    param.filename = [filename];
  }
  const data = postMusicu({
    comm: { uin: uin, format: "json", ct: 24, cv: 0 },
    req_0: {
      module: "vkey.GetVkeyServer",
      method: "CgiGetVkey",
      param: param,
    },
  });
  const body = data && data.req_0 && data.req_0.data ? data.req_0.data : null;
  const info = body && Array.isArray(body.midurlinfo) ? body.midurlinfo[0] : null;
  const purl = info && typeof info.purl === "string" ? info.purl.trim() : "";
  if (!purl) {
    return null;
  }
  const sipList = Array.isArray(body.sip) ? body.sip.filter((s) => typeof s === "string" && s) : [];
  const base = sipList.find((s) => s.startsWith("https://")) || "https://isure.stream.qqmusic.qq.com/";
  const fullUrl = purl.startsWith("http://") || purl.startsWith("https://") ? purl : base + purl;
  return { url: fullUrl, purl: purl };
}

globalThis.bitariaProvider = {
  handshake() {
    return {
      provider_id: "qqmusic",
      display_name: "QQ 音乐",
      protocol_version: 1,
      capabilities: ["search", "lrc_lyric"],
    };
  },

  search(req) {
    if (req.category && req.category !== "track") {
      return { tracks: [], playlists: [], total: 0, has_more: false };
    }
    const limit = Math.max(1, Math.min(30, Number(req.limit) || 20));
    const offset = Math.max(0, Number(req.offset) || 0);
    const pageNum = Math.floor(offset / limit) + 1;
    const cookie = (host.secretGet() || "").trim();
    const uin = extractUin(cookie);
    const data = postMusicu({
      comm: { ct: "19", cv: "1859", uin: uin },
      req_1: {
        module: "music.search.SearchCgiService",
        method: "DoSearchForQQMusicDesktop",
        param: {
          grp: 1,
          num_per_page: limit,
          page_num: pageNum,
          query: String(req.keywords || ""),
          search_type: 0,
        },
      },
    });
    const songBlock =
      data && data.req_1 && data.req_1.data && data.req_1.data.body && data.req_1.data.body.song
        ? data.req_1.data.body.song
        : null;
    let list = songBlock && Array.isArray(songBlock.list) ? songBlock.list : [];
    let total = 0;
    const meta =
      data && data.req_1 && data.req_1.data && data.req_1.data.meta ? data.req_1.data.meta : null;
    if (meta && Number(meta.sum) > 0) {
      total = Number(meta.sum);
    }
    if (list.length === 0) {
      const fallbackUrl =
        "https://c.y.qq.com/soso/fcgi-bin/client_search_cp?p=" +
        pageNum +
        "&n=" +
        limit +
        "&w=" +
        encodeURIComponent(String(req.keywords || "")) +
        "&format=json";
      const fbRaw = host.httpRequest(
        JSON.stringify({ url: fallbackUrl, method: "GET", headers: qqHeaders() }),
      );
      const fbResp = JSON.parse(fbRaw);
      if (!fbResp.error && fbResp.status < 400) {
        const fbData = JSON.parse(fbResp.body);
        const fbSong = fbData && fbData.data && fbData.data.song ? fbData.data.song : null;
        if (fbSong && Array.isArray(fbSong.list)) {
          list = fbSong.list;
          total = Number(fbSong.totalnum) || list.length;
        }
      }
    }
    const tracks = [];
    for (const item of list) {
      const mid = String(item.mid || item.songmid || "").trim();
      if (!mid) continue;
      const singers = Array.isArray(item.singer) ? item.singer : [];
      const artists = singers
        .map((s) => String((s && (s.name || s.title)) || "").trim())
        .filter((name) => name.length > 0);
      const artistIds = singers
        .map((s) => String((s && (s.mid || s.id)) || "").trim())
        .filter((id) => id.length > 0);
      const albumObj = item.album && typeof item.album === "object" ? item.album : null;
      const albumName = String((albumObj && albumObj.name) || item.albumname || "").trim();
      const albumMid = String((albumObj && albumObj.mid) || item.albummid || "").trim();
      const coverUrl = albumMid
        ? "https://y.gtimg.cn/music/photo_new/T002R300x300M000" + albumMid + ".jpg"
        : null;
      const intervalSec = Number(item.interval || 0);
      tracks.push({
        id: mid,
        provider_id: "qqmusic",
        title: String(item.name || item.title || item.songname || mid),
        artists: artists.length > 0 ? artists : ["未知歌手"],
        artist_ids: artistIds,
        album: albumName,
        album_id: albumMid || null,
        cover_url: coverUrl,
        duration_ms: intervalSec > 0 ? Math.round(intervalSec * 1000) : null,
        is_cloud: false,
        is_podcast: false,
      });
    }
    if (total <= 0) total = tracks.length;
    return {
      tracks: tracks,
      playlists: [],
      total: total,
      has_more: offset + tracks.length < total,
    };
  },

  resolveStream(req) {
    const mid = String(req.track_id || "").trim();
    if (!mid) {
      throw new Error("QQ 音乐曲目 ID 不能为空");
    }
    const cookie = (host.secretGet() || "").trim();
    const uin = extractUin(cookie);
    const tier = String(req.tier || "lossless").toLowerCase();
    const candidates = [];
    if (cookie) {
      if (tier === "hires" || tier === "lossless" || tier === "jymaster" || tier === "sky") {
        candidates.push("F000" + mid + ".flac");
      }
      candidates.push("M800" + mid + ".mp3");
      candidates.push("M500" + mid + ".mp3");
    }
    candidates.push(null);
    candidates.push("C400" + mid + ".m4a");

    let resolved = null;
    for (const filename of candidates) {
      resolved = requestVkey(mid, uin, filename);
      if (resolved) break;
    }
    if (!resolved) {
      throw new Error("QQ 音乐未返回可播直链（该曲目可能需要 VIP Cookie 或版权受限）");
    }
    const guessed = inferContainerAndBitrate(resolved.purl);
    return {
      url: resolved.url,
      headers: [
        ["Referer", "https://y.qq.com/"],
        ["User-Agent", QQ_UA],
      ],
      container_hint: guessed.container,
      declared_bitrate_bps: guessed.bitrate,
      size_bytes: null,
      expires_at_unix_ms: Date.now() + 20 * 60 * 1000,
      origin_tag: { kind: "official_original" },
    };
  },

  getLyric(req) {
    const mid = String(req.track_id || "").trim();
    if (!mid) {
      return { lrc: "", tlyric: null, romalrc: null, yrc: null };
    }
    const url =
      "https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=" +
      encodeURIComponent(mid) +
      "&g_tk=5381&format=json&inCharset=utf8&outCharset=utf-8&nobase64=1";
    const raw = host.httpRequest(
      JSON.stringify({
        url: url,
        method: "GET",
        headers: qqHeaders(),
      }),
    );
    const resp = JSON.parse(raw);
    if (resp.error || resp.status >= 400) {
      return { lrc: "", tlyric: null, romalrc: null, yrc: null };
    }
    const data = JSON.parse(resp.body);
    return {
      lrc: typeof data.lyric === "string" ? data.lyric : "",
      tlyric: typeof data.trans === "string" && data.trans.trim() ? data.trans : null,
      romalrc: null,
      yrc: null,
    };
  },
};
