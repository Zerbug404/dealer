"use client";

import { useState } from "react";
import { grow } from "../content";
import styles from "../site.module.css";
import { useGoods } from "./goods";
import { SamplePhoto } from "./sample-photo";
import { rupees } from "./samples";
import { Segments } from "./segments";

export function Report() {
  const [index, setIndex] = useState(0);
  const { trade } = useGoods();
  const report = grow.reports[index] ?? grow.reports[0];
  const most = report.values[0];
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
      <ul className={styles.columns} data-goods={!report.labels || undefined} data-arrive>
        {report.values.map((value, position) => {
          const product = report.labels ? null : trade.products[position];
          return (
            <li key={position}>
              {product ? (
                <em>
                  <SamplePhoto photo={product.photo} />
                </em>
              ) : null}
              <b>{rupees(value)}</b>
              <span>{product ? product.name : report.labels?.[position]}</span>
              <i style={{ flexBasis: `calc((100% - 10.5rem) * ${value / most})` }} />
            </li>
          );
        })}
      </ul>
    </>
  );
}
