"use client";

/* eslint-disable @next/next/no-img-element -- small, already optimised files in public/assets/website */
import { useState } from "react";
import { grow } from "../content";
import styles from "../site.module.css";
import { Segments } from "./segments";

export function Report() {
  const [index, setIndex] = useState(0);
  const report = grow.reports[index] ?? grow.reports[0];
  const most = report.columns[0].value;
  return (
    <>
      <div className={styles.reportBar}>
        <Segments
          onGreen
          label="Report"
          options={grow.reports.map(({ name }) => name)}
          value={index}
          onChange={setIndex}
        />
        <small>{report.note}</small>
      </div>
      <ul className={styles.columns} data-arrive>
        {report.columns.map((column, position) => (
          <li key={position}>
            {"image" in column ? <img src={`/assets/website/${column.image}.webp`} alt="" /> : null}
            <b>{column.value.toLocaleString("en-US")}</b>
            <span>{column.label}</span>
            <i style={{ flexBasis: `calc((100% - 10.5rem) * ${column.value / most})` }} />
          </li>
        ))}
      </ul>
    </>
  );
}
