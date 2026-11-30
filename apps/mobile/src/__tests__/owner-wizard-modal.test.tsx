import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { OwnerWizardModal } from '../components/owner-wizard-modal';

describe('OwnerWizardModal 7-Step Listing Wizard', () => {
  it('renders step 1 with basic details inputs when visible is true', async () => {
    await render(<OwnerWizardModal visible={true} onClose={jest.fn()} onSubmit={jest.fn()} />);

    expect(screen.getByText('Add New Property')).toBeTruthy();
    expect(screen.getByText('Step 1 of 7')).toBeTruthy();
    expect(screen.getByText('Step 1: Basic Details')).toBeTruthy();
    expect(screen.getByText('Accommodation Type')).toBeTruthy();
    expect(screen.getByText('Gender Policy')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next Step' })).toBeTruthy();
  });

  it('progresses to Step 2 when Next Step is pressed', async () => {
    await render(<OwnerWizardModal visible={true} onClose={jest.fn()} onSubmit={jest.fn()} />);

    const nextBtn = screen.getByRole('button', { name: 'Next Step' });
    fireEvent.press(nextBtn);

    await waitFor(() => {
      expect(screen.getByText('Step 2 of 7')).toBeTruthy();
      expect(screen.getByText('Step 2: Campus Proximity')).toBeTruthy();
      expect(screen.getByText('Campus Hub / Locality')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    });
  });

  it('navigates through all steps to step 7 and submits', async () => {
    const onSubmit = jest.fn();
    await render(<OwnerWizardModal visible={true} onClose={jest.fn()} onSubmit={onSubmit} />);

    // Step 1 -> 2
    fireEvent.press(screen.getByRole('button', { name: 'Next Step' }));
    await waitFor(() => expect(screen.getByText('Step 2 of 7')).toBeTruthy());

    // Step 2 -> 3
    fireEvent.press(screen.getByRole('button', { name: 'Next Step' }));
    await waitFor(() => expect(screen.getByText('Step 3 of 7')).toBeTruthy());

    // Step 3 -> 4
    fireEvent.press(screen.getByRole('button', { name: 'Next Step' }));
    await waitFor(() => expect(screen.getByText('Step 4 of 7')).toBeTruthy());

    // Step 4 -> 5
    fireEvent.press(screen.getByRole('button', { name: 'Next Step' }));
    await waitFor(() => expect(screen.getByText('Step 5 of 7')).toBeTruthy());

    // Step 5 -> 6
    fireEvent.press(screen.getByRole('button', { name: 'Next Step' }));
    await waitFor(() => expect(screen.getByText('Step 6 of 7')).toBeTruthy());

    // Step 6 -> 7
    fireEvent.press(screen.getByRole('button', { name: 'Next Step' }));
    await waitFor(() => {
      expect(screen.getByText('Step 7 of 7')).toBeTruthy();
      expect(screen.getByText('Step 7: Verification Review')).toBeTruthy();
    });

    const submitBtn = screen.getByRole('button', { name: 'Submit Listing' });
    expect(submitBtn).toBeTruthy();

    fireEvent.press(submitBtn);
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'under_review',
          isVerified: false,
        }),
      );
    });
  });

  it('invokes onClose when Close button is pressed', async () => {
    const onClose = jest.fn();
    await render(<OwnerWizardModal visible={true} onClose={onClose} onSubmit={jest.fn()} />);

    const closeBtn = screen.getByLabelText('Close listing wizard');
    fireEvent.press(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
