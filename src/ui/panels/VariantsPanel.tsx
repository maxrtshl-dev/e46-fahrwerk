import { useMemo } from "react";
import { computeAll } from "../../app/compute";
import { initialSetup, useData, useSetup, type Setup } from "../../app/store";
import { describe, variantSetup } from "../../app/variants";
import { findings, headline } from "../../app/verdict";
import { Dot, Group } from "../kit/controls";
import { Icon } from "../kit/icons";

export function VariantsPanel() {
  const s = useSetup();
  const d = useData();
  const now = JSON.stringify(variantSetup(s));
  const list = useMemo(
    () =>
      s.variants.map((v) => {
        const full: Setup = { ...initialSetup, ...v.setup };
        return { v, info: describe(v.setup), head: headline(findings(d, full, computeAll(d, full))) };
      }),
    [s.variants, d],
  );
  const cur = describe(variantSetup(s));
  const saved = s.variants.some((v) => JSON.stringify(v.setup) === now);
  return (
    <>
      <div className="save-card">
        <div>
          <b>{cur.name}</b>
          <span>{cur.detail}</span>
        </div>
        <button type="button" className="pill" disabled={saved} onClick={s.saveVariant}>
          {saved ? "Gespeichert" : "Speichern"}
        </button>
      </div>
      {list.length > 0 ? (
        <Group title="Gespeichert">
          {list.map(({ v, info, head }) => (
            <div key={v.id} className="variant">
              <button type="button" className="row" onClick={() => s.loadVariant(v.id)} aria-pressed={JSON.stringify(v.setup) === now}>
                <Dot level={head.level} />
                <span className="row-main">
                  <span className="row-title">{info.name}</span>
                  <span className="row-detail">{info.detail}</span>
                  <span className="row-detail">
                    {head.title}
                    {head.more > 0 ? ` +${head.more}` : ""}
                  </span>
                </span>
              </button>
              <button type="button" className="variant-drop" aria-label={`${info.name} löschen`} onClick={() => s.dropVariant(v.id)}>
                <Icon name="zu" size={15} weight={2.2} />
              </button>
            </div>
          ))}
        </Group>
      ) : (
        <p className="foot">Noch nichts gespeichert. Stell dir eine Kombination zusammen und leg sie hier ab, dann kannst du sie antippen und vergleichen.</p>
      )}
    </>
  );
}
