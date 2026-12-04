import React from 'react';
import { render } from '@testing-library/react-native';
import { BrandWordmark } from '../components/brand-wordmark';
import { tokens } from '../theme';

describe('BrandWordmark (Mobile)', () => {
  it('renders light variant with Deep Indigo Dormio and Royal Violet Stay and accessible label DormioStay', async () => {
    const { getByLabelText, getByText } = await render(<BrandWordmark variant="light" />);
    expect(getByLabelText('DormioStay')).toBeTruthy();

    const dormio = getByText('Dormio');
    const stay = getByText('Stay');
    expect(dormio.props.style).toEqual({ color: tokens.colors.brandWordmarkDormioLight });
    expect(stay.props.style).toEqual({ color: tokens.colors.brandWordmarkStayLight });
    expect(tokens.colors.brandWordmarkDormioLight).toBe('#312e81');
    expect(tokens.colors.brandWordmarkStayLight).toBe('#6d4aff');
  });

  it('renders dark variant with White Dormio and Light Lavender Stay', async () => {
    const { getByText } = await render(<BrandWordmark variant="dark" />);
    const dormio = getByText('Dormio');
    const stay = getByText('Stay');
    expect(dormio.props.style).toEqual({ color: tokens.colors.brandWordmarkDormioDark });
    expect(stay.props.style).toEqual({ color: tokens.colors.brandWordmarkStayDark });
    expect(tokens.colors.brandWordmarkDormioDark).toBe('#ffffff');
    expect(tokens.colors.brandWordmarkStayDark).toBe('#c4b5fd');
  });

  it('renders official DormioStay logo when showLogo is enabled', async () => {
    const { getByLabelText } = await render(<BrandWordmark variant="light" showLogo />);
    expect(getByLabelText('DormioStay logo')).toBeTruthy();
  });
});
