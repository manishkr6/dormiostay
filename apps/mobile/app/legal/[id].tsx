import { useLocalSearchParams, useRouter } from 'expo-router';
import { LEGAL_DOCUMENTS } from '../../../legal-content';
import {
  legalDocumentId,
  LegalDocumentContent,
  LegalDocumentLinks,
  legalRoute,
} from '../../src/components/legal-document';
import { Screen } from '../../src/components/screen';
import { Body, Card, Heading } from '../../src/components/ui';

/** Any policy or help document outside signup, which shows them in a modal instead (T-44M). */
export default function LegalDocumentScreen() {
  const router = useRouter();
  const id = legalDocumentId(useLocalSearchParams<{ id?: string | string[] }>().id);

  return (
    <Screen key={id} title={id ? LEGAL_DOCUMENTS[id].title : 'Page not found'}>
      <Card>
        {id ? (
          <LegalDocumentContent id={id} />
        ) : (
          <Body>We couldn’t find that page. Choose one of the pages below.</Body>
        )}
      </Card>
      <Card>
        <Heading>Policies and help</Heading>
        <LegalDocumentLinks
          exclude={id ?? undefined}
          onOpen={(next) => router.push(legalRoute(next))}
        />
      </Card>
    </Screen>
  );
}
