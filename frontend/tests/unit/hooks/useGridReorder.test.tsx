import React, { useState } from 'react';
import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useGridReorder } from '@/hooks/useGridReorder';

function Grid() {
  const [ids, setIds] = useState(['a', 'b', 'c']);
  const reorder = useGridReorder(ids, setIds);
  return (
    <>
      <div ref={reorder.gridRef}>
        {ids.map((id) => (
          <div key={id} data-reorder-item>
            <button type="button" {...reorder.handleProps(id)}>
              {id}
            </button>
          </div>
        ))}
      </div>
      <p role="status">{reorder.announcement}</p>
    </>
  );
}

const order = () => screen.getAllByRole('button').map((button) => button.textContent);

describe('useGridReorder', () => {
  it('moves an item with the arrow keys, keeps its focus and announces the position', () => {
    render(<Grid />);
    screen.getByText('a').focus();
    fireEvent.keyDown(screen.getByText('a'), { key: 'ArrowRight' });

    expect(order()).toEqual(['b', 'a', 'c']);
    expect(document.activeElement).toBe(screen.getByText('a'));
    expect(screen.getByRole('status')).toHaveTextContent('Moved to position 2 of 3');
  });

  it('stays put at the ends of the grid', () => {
    render(<Grid />);
    fireEvent.keyDown(screen.getByText('a'), { key: 'ArrowLeft' });
    fireEvent.keyDown(screen.getByText('c'), { key: 'ArrowDown' });
    expect(order()).toEqual(['a', 'b', 'c']);
  });
});
