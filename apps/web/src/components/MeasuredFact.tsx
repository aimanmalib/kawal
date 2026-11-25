// One fact quoted from docs/MEASURED.md, with its markdown links shown as links (they open the source file).
import judge from '../../../../config/judge.json';
import { factParts } from '../lib/measured';
import { Outbound } from './Link';

export function MeasuredFact({ fact }: { fact: string }) {
  return (
    <>
      {factParts(fact, judge.docsBase).map((p, i) =>
        p.href ? (
          <Outbound key={i} href={p.href}>
            {p.text}
          </Outbound>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
