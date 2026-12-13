import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { PropertyDetailPlaceholderPage } from './PropertyDetailPlaceholderPage';

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="properties/:slug" element={<PropertyDetailPlaceholderPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PropertyDetailPlaceholderPage', () => {
  it('shows an already-decoded slug such as /properties/%25 without decoding it again', () => {
    renderAt('/properties/%25');
    expect(screen.getByText(/You selected "%"\./)).toBeInTheDocument();
  });

  it('shows a normal slug', () => {
    renderAt('/properties/kanchenjunga-view-pg');
    expect(screen.getByText(/You selected "kanchenjunga-view-pg"\./)).toBeInTheDocument();
  });
});
