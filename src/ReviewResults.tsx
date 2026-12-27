import { useDeferredValue, useState } from "react";
import type { Profile } from "../server/evidence";

interface TrackReview {
  key: string;
  title: string;
  artist: string;
  genre: string;
  destination?: string | null;
  confidence: string;
  reason: string;
  blocked: string;
  ballad?: Profile;
  sources: string[];
  observations?: string[];
}

const labels = {
  yes: "Ballad match",
  no: "Outside Ballads",
  uncertain: "Uncertain",
  legacy: "Needs reassessment",
};
const fields = [
  "romance",
  "melancholy",
  "solo",
  "tempo",
  "key",
  "chords",
] as const;
const verdict = (track: TrackReview) => track.ballad?.verdict ?? "legacy";

function Findings({ track }: { track: TrackReview }) {
  const { ballad } = track;
  return (
    <>
      <p>
        {track.confidence} confidence · {track.blocked}
      </p>
      <p dir="auto">{track.reason}</p>
      {ballad && (
        <dl className="fit-facts">
          {fields.map((field) => (
            <div key={field}>
              <dt>{field}</dt>
              <dd>{ballad[field] || "Not verified"}</dd>
            </div>
          ))}
        </dl>
      )}
      {track.sources.map((url, index) => (
        <p key={index}>
          <a href={url} target="_blank" rel="noopener noreferrer">
            [{index + 1}] {new URL(url).hostname}
          </a>{" "}
          {track.observations?.[index]}
        </p>
      ))}
    </>
  );
}

interface ResultsProps {
  tracks: TrackReview[];
  mode: "single" | "batch";
}

export function ReviewResults({ tracks, mode }: ResultsProps) {
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search.trim().toLowerCase());
  if (!tracks.length) return null;
  const matches = tracks.filter(
    (track) =>
      (!filter || verdict(track) === filter) &&
      (!query ||
        [track.artist, track.title, track.genre, track.destination].some(
          (value) => value?.toLowerCase().includes(query),
        )),
  );
  return (
    <div className="review-results">
      {mode === "batch" && (
        <div className="review-filter">
          <input
            type="search"
            value={search}
            aria-label="Search results"
            placeholder="Song, artist, genre or playlist"
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            value={filter}
            aria-label="Ballad fit"
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">All results ({tracks.length})</option>
            {Object.entries(labels).map(([key, name]) => {
              const count = tracks.filter(
                (track) => verdict(track) === key,
              ).length;
              return (
                count > 0 && (
                  <option key={key} value={key}>
                    {name} ({count})
                  </option>
                )
              );
            })}
          </select>
          <small role="status">
            {matches.length} of {tracks.length}
          </small>
        </div>
      )}
      {!matches.length && (
        <p>Clear the search or choose another ballad filter.</p>
      )}
      {matches.map((track) => (
        <details key={track.key} open={mode === "single" || undefined}>
          <summary>
            <span dir="auto">
              {track.artist} · {track.title}
              <small>
                {track.genre}
                {track.destination && " → " + track.destination}
              </small>
            </span>
            <span className="fit-status" data-fit={verdict(track)}>
              {labels[verdict(track)]}
            </span>
          </summary>
          <Findings track={track} />
        </details>
      ))}
    </div>
  );
}
