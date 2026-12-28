import { Check, ChevronDown } from "lucide-react";
import { LayeredSymbol } from "@/ui/symbol";
import { free, network, questions, start } from "../content";
import { JoinLink } from "../join-link";
import styles from "../site.module.css";
import { WhatsAppButton } from "../whatsapp-button";
import { IndustryIcon } from "./industry-icon";

export function NetworkSection() {
  return (
    <section id="network" tabIndex={-1} className={`${styles.block} ${styles.paper}`}>
      <div className={styles.wrap}>
        <div className={styles.network} data-arrive>
          <h2>{network.title}</h2>
          <p>{network.line}</p>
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
        <div className={styles.startLinks}>
          <JoinLink className={`${styles.button} ${styles.white}`} />
          <WhatsAppButton className={`${styles.button} ${styles.outline}`} />
        </div>
        <div className={styles.startSymbol} data-arrive>
          <LayeredSymbol
            layerClassNames={[styles.startBack, styles.startMiddle, styles.startFront]}
          />
        </div>
      </div>
    </section>
  );
}
