import { useRouter } from 'expo-router';
import { LEGAL_DOCUMENTS } from '../../legal-content';
import {
  LegalDocumentContent,
  LegalDocumentLinks,
  legalRoute,
  SupportEmail,
} from '../src/components/legal-document';
import { Screen } from '../src/components/screen';
import { Body, Button, Card, Heading } from '../src/components/ui';

export default function HelpScreen() {
  const router = useRouter();

  return (
    <Screen title="Help & Support" subtitle="Answers for students and property owners">
      <Card>
        <Heading>{LEGAL_DOCUMENTS.faq.title}</Heading>
        <LegalDocumentContent id="faq" />
      </Card>

      <Card>
        <Heading>Contact Support</Heading>
        <Body muted>Need help with your account or have a safety concern?</Body>
        <SupportEmail />
      </Card>

      <Card>
        <Heading>Policies and guides</Heading>
        <LegalDocumentLinks exclude="faq" onOpen={(id) => router.push(legalRoute(id))} />
      </Card>

      <Button label="Back to Explore" variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}
