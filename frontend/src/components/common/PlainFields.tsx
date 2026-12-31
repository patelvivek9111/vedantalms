import React from 'react';
import { fieldRows } from '../../utils/plainText';

/** A saved record as a list of labels and values. */
const PlainFields: React.FC<{ data: unknown; empty?: string }> = ({ data, empty = 'Nothing set.' }) => {
  const rows = fieldRows(data);
  if (!rows.length) return <p>{empty}</p>;
  return (
    <dl className="space-y-1">
      {rows.map((r) => (
        <div key={r.label} className="break-words">
          <dt className="inline font-medium">{r.label}:</dt> <dd className="inline">{r.text}</dd>
        </div>
      ))}
    </dl>
  );
};

export default PlainFields;
