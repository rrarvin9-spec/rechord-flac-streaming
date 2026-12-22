// ReChord module: Internet Archive FLAC
// Only returns real FLAC files.

const SEARCH_API = "https://archive.org/advancedsearch.php";
const METADATA_API = "https://archive.org/metadata/";

function valueOf(value, fallback) {
  if (Array.isArray(value)) {
    return String(value[0] == null ? (fallback || "") : value[0]);
  }
  return value == null ? (fallback || "") : String(value);
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response || !response.ok) {
    throw new Error("Internet Archive request failed");
  }
  return response.json();
}

function searchUrl(term, limit) {
  const parts = term.split(/\s+[-–—]\s+/);
  let query;

  if (parts.length >= 2) {
    const artist = parts[0].trim().replace(/"/g, " ");
    const title = parts.slice(1).join(" ").trim().replace(/"/g, " ");
    query = 'mediatype:audio AND (creator:"' + artist +
      '" OR title:"' + title + '")';
  } else {
    const clean = term.replace(/"/g, " ");
    query = 'mediatype:audio AND (title:"' + clean +
      '" OR creator:"' + clean + '")';
  }

  const fields = ["identifier", "title", "creator"]
    .map(function (field) {
      return "&fl%5B%5D=" + encodeURIComponent(field);
    }).join("");

  return SEARCH_API + "?q=" + encodeURIComponent(query) +
    fields + "&rows=" + encodeURIComponent(
      String(Math.min(Math.max(Number(limit) || 20, 1), 50))
    ) + "&page=1&output=json&sort%5B%5D=downloads+desc";
}

async function getFlacFiles(identifier) {
  const data = await getJson(
    METADATA_API + encodeURIComponent(identifier)
  );
  const files = Array.isArray(data.files) ? data.files : [];

  return files.filter(function (file) {
    const name = valueOf(file.name, "").toLowerCase();
    const format = valueOf(file.format, "").toLowerCase();
    return name.endsWith(".flac") || format === "flac";
  });
}

module.exports.searchTracks = async function (query, limit, context) {
  const term = String(query || "").trim();
  if (!term) return { tracks: [], total: 0 };

  const data = await getJson(searchUrl(term, limit));
  const items = data && data.response &&
    Array.isArray(data.response.docs) ? data.response.docs : [];

  const groups = await Promise.all(items.map(async function (item) {
    const identifier = valueOf(item.identifier, "");
    if (!identifier) return [];

    try {
      const files = await getFlacFiles(identifier);

      return files.map(function (file) {
        const filename = valueOf(file.name, "");
        const artist = valueOf(item.creator, "Unknown artist");
        const title = filename.split("/").pop()
          .replace(/\.flac$/i, "")
          .replace(/[_-]+/g, " ");

        return {
          id: identifier + "::" + filename,
          title: title || valueOf(item.title, identifier),
          artist: artist,
          album: valueOf(item.title, identifier),
          albumId: identifier,
          albumCover: "https://archive.org/services/img/" +
            encodeURIComponent(identifier),
          duration: Math.round(Number(file.length) || 0),
          audioQuality: "LOSSLESS FLAC",
          format: "FLAC",
          availableQualities: ["FLAC"]
        };
      });
    } catch (error) {
      return [];
    }
  }));

  const tracks = groups.flat().slice(
    0, Math.min(Math.max(Number(limit) || 20, 1), 50)
  );

  return { tracks: tracks, total: tracks.length };
};

module.exports.getTrackStreamUrl = async function (
  trackId, preferredQuality, context
) {
  const id = String(trackId || "");
  const splitAt = id.indexOf("::");

  if (splitAt <= 0) {
    throw new Error("Invalid Internet Archive track ID");
  }

  const identifier = id.slice(0, splitAt);
  const filename = id.slice(splitAt + 2);

  if (!filename || !filename.toLowerCase().endsWith(".flac")) {
    throw new Error("Selected file is not FLAC");
  }

  const data = await getJson(
    METADATA_API + encodeURIComponent(identifier)
  );
  const files = Array.isArray(data.files) ? data.files : [];

  const file = files.find(function (entry) {
    return valueOf(entry.name, "") === filename;
  });

  if (!file) {
    throw new Error("FLAC file is no longer available");
  }

  const encodedPath = filename.split("/")
    .map(encodeURIComponent).join("/");

  return {
    streamUrl: "https://archive.org/download/" +
      encodeURIComponent(identifier) + "/" + encodedPath,
    track: {
      id: id,
      audioQuality: "LOSSLESS FLAC",
      mimeType: "audio/flac",
      audioModes: ["STEREO"]
    }
  };
};
