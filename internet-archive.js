// ReChord source module: Internet Archive FLAC
// Uses public Internet Archive search and metadata endpoints.
// Only returns files that are actually listed as FLAC.

const SEARCH_API = "https://archive.org/advancedsearch.php";
const METADATA_API = "https://archive.org/metadata/";

const textValue = (value, fallback = "") =>
  Array.isArray(value) ? String(value[0] ?? fallback) :
  value == null ? fallback : String(value);

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Internet Archive HTTP ${response.status}`);
  return response.json();
}

function buildSearchUrl(term) {
  const params = new URLSearchParams();
  // Restrict to audio items and search the supplied phrase.
  params.set("q", `mediatype:audio AND "${term.replace(/"/g, " ")}"`);
  for (const field of ["identifier", "title", "creator", "licenseurl"]) {
    params.append("fl[]", field);
  }
  params.set("rows", "20");
  params.set("page", "1");
  params.set("output", "json");
  params.append("sort[]", "downloads desc");
  return `${SEARCH_API}?${params.toString()}`;
}

async function flacFilesFor(identifier) {
  const data = await getJson(METADATA_API + encodeURIComponent(identifier));
  const files = Array.isArray(data.files) ? data.files : [];
  return files.filter(file => {
    const name = textValue(file.name).toLowerCase();
    const format = textValue(file.format).toLowerCase();
    return name.endsWith(".flac") || format === "flac";
  });
}

export async function searchTracks(query) {
  const term = String(query ?? "").trim();
  if (!term) return { tracks: [], total: 0 };

  const data = await getJson(buildSearchUrl(term));
  const items = data?.response?.docs ?? [];

  // Limit parallel metadata lookups to the first 20 search results.
  const groups = await Promise.all(items.map(async item => {
    const identifier = textValue(item.identifier);
    if (!identifier) return [];
    try {
      const files = await flacFilesFor(identifier);
      return files.map(file => {
        const filename = textValue(file.name);
        const albumTitle = textValue(item.title, identifier);
        const artist = textValue(item.creator, "Unknown artist");
        return {
          id: `${identifier}::${filename}`,
          title: filename.split("/").pop().replace(/\.flac$/i, "").replace(/[_-]+/g, " "),
          artist,
          artistId: artist,
          album: albumTitle,
          albumId: identifier,
          albumCover: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
          duration: Number(file.length) || 0,
          trackNumber: 0,
          audioQuality: "Lossless",
          format: "FLAC",
          availableQualities: ["FLAC"],
          sourcePage: `https://archive.org/details/${encodeURIComponent(identifier)}`,
          license: textValue(item.licenseurl, "Check rights on the item page")
        };
      });
    } catch (_) {
      return [];
    }
  }));

  const tracks = groups.flat();
  return { tracks, total: tracks.length };
}

export async function getTrackStreamUrl(track) {
  const id = String(track?.id ?? "");
  const splitAt = id.indexOf("::");
  if (splitAt <= 0) throw new Error("Invalid Internet Archive track ID");

  const identifier = id.slice(0, splitAt);
  const filename = id.slice(splitAt + 2);
  if (!filename.toLowerCase().endsWith(".flac")) {
    throw new Error("Selected file is not FLAC");
  }

  // Re-check metadata before returning a playable URL.
  const data = await getJson(METADATA_API + encodeURIComponent(identifier));
  const files = Array.isArray(data.files) ? data.files : [];
  const file = files.find(entry => textValue(entry.name) === filename);
  if (!file) throw new Error("FLAC file is no longer available");

  const encodedPath = filename.split("/").map(encodeURIComponent).join("/");
  return {
    streamUrl: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedPath}`,
    track: {
      id,
      audioQuality: "Lossless",
      mimeType: "audio/flac",
      bitDepth: 0,
      sampleRate: 0,
      bitrate: 0,
      audioModes: ["FLAC"]
    }
  };
}
