import { Screen } from '../../src/components/screen';
import { HostApplicationSection } from '../../src/components/host-application-section';

export default function OwnerApplicationScreen() {
  return (
    <Screen
      title="Host Application"
      subtitle="Submit verification details and private documents"
      safeBottom={false}
    >
      <HostApplicationSection />
    </Screen>
  );
}
