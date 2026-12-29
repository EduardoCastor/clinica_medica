import React from 'react';
import { splitHighlightSegments } from '../searchIndex';

export const HelpCenterHighlight: React.FC<{
  text: string;
  query: string;
}> = ({ text, query }) => {
  const segments = splitHighlightSegments(text, query);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark
            key={idx}
            className="bg-amber-100 text-slate-900 rounded px-0.5 font-semibold"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
};
