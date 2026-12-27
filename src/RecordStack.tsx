import { memo, useId } from "react";
import { ArrowUpRight } from "lucide-react";

const layers = ["#143758", "#316894", "#69adce", "#c2ecf8"];

// Project the vinyl and its sleeve onto the same plane, including the edge.
export const RecordStack = memo(function RecordStack() {
  const id = useId();
  return (
    <svg className="record-stack" aria-hidden="true" viewBox="0 0 460 360">
      <defs>
        <linearGradient id={id + "glass"} x2="0.9" y2="0.65">
          <stop stopColor="#fff" stopOpacity=".7" />
          <stop offset=".48" stopColor="#fff" stopOpacity=".04" />
          <stop offset="1" stopColor="#86badd" stopOpacity=".44" />
        </linearGradient>
        <linearGradient id={id + "disc"} x2="1" y2=".3">
          <stop stopColor="#10273e" />
          <stop offset=".3" stopColor="#375779" />
          <stop offset=".53" stopColor="#0a1b30" />
          <stop offset=".79" stopColor="#28537a" />
          <stop offset="1" stopColor="#081c2e" />
        </linearGradient>
      </defs>
      {layers.map((fill, i) => (
        <g key={fill} transform={`translate(230 ${242 - i * 43})`}>
          <path d="M-200 0 0 95 200 0v10L0 105 -200 10Z" fill={fill} />
          <path d="M0 95 200 0v10L0 105Z" fill="#082545" opacity=".24" />
          <path
            d="M-200 0 0 -95 200 0 0 95Z"
            fill={fill}
            fillOpacity=".74"
            stroke="#effaff"
          />
          {i === 3 && (
            <g transform="scale(1 .475)">
              <circle
                r="128"
                fill={`url(#${id}disc)`}
                stroke="#0b1f33"
                strokeWidth="4"
              />
              {Array.from({ length: 19 }, (_, n) => (
                <circle
                  key={n}
                  r={49 + n * 4}
                  stroke="#bbdaef"
                  opacity=".32"
                  fill="none"
                />
              ))}
              <circle r="43" fill="#ff795c" />
              <circle r="35" fill="none" stroke="white" strokeWidth="2" />
              <circle r="7" fill="#0b1f33" />
            </g>
          )}
          <path
            d="M-200 0 0 -95 200 0 0 95Z"
            fill={`url(#${id}glass)`}
            opacity={i === 3 ? 0.42 : 0.78}
          />
        </g>
      ))}
    </svg>
  );
});

interface SpotlightProps {
  mode: "research" | "compare";
  onOpen: () => void;
}

export function Spotlight({ mode, onOpen }: SpotlightProps) {
  const research = mode === "research";
  return (
    <section
      className="banner"
      aria-label={research ? "Song research" : "Backup comparison"}
    >
      <div>
        <h2>
          {research ? "Where does this song belong?" : "Compare your backups"}
        </h2>
        <p>
          {research
            ? "Share a title, link or screenshot for a genre match with sources."
            : "Review missing tracks and changes before restoring a playlist."}
        </p>
        <button onClick={onOpen}>
          {research ? "Find a playlist" : "Open comparison"}{" "}
          <ArrowUpRight aria-hidden="true" />
        </button>
      </div>
      <RecordStack />
    </section>
  );
}
