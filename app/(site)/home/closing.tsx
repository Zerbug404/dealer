import { Check, ChevronDown } from "lucide-react";
import { symbolLayers } from "@/ui/brand-paths";
import { LayeredSymbol } from "@/ui/symbol";
import { free, network, questions, start } from "../content";
import { JoinLink } from "../join-link";
import styles from "../site.module.css";
import { IndustryIcon } from "./industry-icon";

const photos = [
  { file: "port", x: 235, y: -10, width: 490, height: 610, textX: 548, textY: 470 },
  { file: "warehouse", x: 60, y: 235, width: 560, height: 410, textX: 330, textY: 556 },
  { file: "lathe", x: -30, y: 385, width: 372, height: 265, textX: 26, textY: 606 },
] as const;

export function NetworkSection() {
  return (
    <section id="network" tabIndex={-1} className={`${styles.block} ${styles.paper}`}>
      <div className={styles.wrap}>
        <div className={styles.network}>
          <div data-arrive>
            <h2>{network.title}</h2>
            <p>{network.line}</p>
          </div>
          <svg
            viewBox="0 0 712 644"
            role="img"
            aria-label="The DEALER symbol: a workshop in front, its distributor behind it, and the importer behind them both"
            className={styles.photoSymbol}
            data-arrive
          >
            <defs>
              {photos.map(({ file }, index) => (
                <clipPath key={file} id={`site-photo-${file}`}>
                  <path d={symbolLayers[index]} />
                </clipPath>
              ))}
            </defs>
            {photos.map(({ file, textX, textY, ...box }, index) => (
              <g key={file}>
                <g clipPath={`url(#site-photo-${file})`}>
                  <image
                    {...box}
                    href={`/assets/website/${file}.webp`}
                    preserveAspectRatio="xMidYMid slice"
                  />
                  <rect {...box} />
                </g>
                <text x={textX} y={textY}>
                  {network.photos[index]}
                </text>
              </g>
            ))}
          </svg>
        </div>
        <ul className={styles.industries}>
          {network.industries.map(({ id, name, text }) => (
            <li key={id}>
              <i>
                <IndustryIcon industry={id} />
              </i>
              <b>{name}</b>
              <span>{text}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function FreeSection() {
  return (
    <section id="free" tabIndex={-1} className={`${styles.block} ${styles.mint}`}>
      <div className={`${styles.wrap} ${styles.free}`}>
        <h2 data-arrive>{free.title}</h2>
        <ul>
          {free.points.map((point) => (
            <li key={point}>
              <Check aria-hidden="true" />
              {point}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function QuestionsSection() {
  return (
    <section id="questions" tabIndex={-1} className={`${styles.block} ${styles.paper}`}>
      <div className={`${styles.wrap} ${styles.questions}`}>
        <h2>{questions.title}</h2>
        <div>
          {questions.items.map(({ question, answer }, index) => (
            <details key={question} open={index === 0}>
              <summary>
                {question}
                <ChevronDown aria-hidden="true" />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function StartSection() {
  return (
    <section id="start" tabIndex={-1} className={`${styles.block} ${styles.dark} ${styles.start}`}>
      <div className={styles.wrap}>
        <h2>
          {start.title.map((line, index) => (
            <span key={line}>
              {line}
              {index === 0 ? " " : ""}
            </span>
          ))}
        </h2>
        <JoinLink className={`${styles.button} ${styles.white}`} />
        <div className={styles.startSymbol} data-arrive>
          <LayeredSymbol
            layerClassNames={[styles.startBack, styles.startMiddle, styles.startFront]}
          />
        </div>
      </div>
    </section>
  );
}
