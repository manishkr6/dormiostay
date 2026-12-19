import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { OwnerWizardWorkspace } from '../../../../src/components/owner/wizard/OwnerWizardWorkspace';

export default function EditOwnerPropertyScreen() {
  const { propertyId } = useLocalSearchParams<{ propertyId: string }>();
  return <OwnerWizardWorkspace propertyId={propertyId} />;
}
