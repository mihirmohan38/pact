/**
 * Base email layout — used by all Pact transactional emails.
 *
 * Design: clean, minimal, professional. Forest green accent. No decorative clutter.
 */
import {
  Body,
  Container,
  Head,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import type { ReactNode } from "react";

interface EmailLayoutProps {
  preview: string;
  children: ReactNode;
}

const styles = {
  body: {
    backgroundColor: "#faf9f7",
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    margin: "0",
    padding: "0",
  },
  container: {
    backgroundColor: "#ffffff",
    border: "1px solid #e5e7eb",
    borderRadius: "8px",
    margin: "40px auto",
    maxWidth: "560px",
    padding: "0",
  },
  header: {
    backgroundColor: "#166534",
    borderRadius: "8px 8px 0 0",
    padding: "20px 32px",
  },
  headerText: {
    color: "#ffffff",
    fontSize: "18px",
    fontWeight: "700",
    margin: "0",
    letterSpacing: "-0.3px",
  },
  content: {
    padding: "32px",
  },
  footer: {
    padding: "0 32px 24px",
  },
  footerText: {
    color: "#9ca3af",
    fontSize: "12px",
    margin: "0",
  },
  hr: {
    borderColor: "#f3f4f6",
    margin: "0 32px",
  },
} as const;

export function EmailLayout({ preview, children }: EmailLayoutProps) {
  return (
    <Html>
      <Head />
      <Preview>{preview}</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Section style={styles.header}>
            <Text style={styles.headerText}>Pact</Text>
          </Section>
          <Section style={styles.content}>{children}</Section>
          <Hr style={styles.hr} />
          <Section style={styles.footer}>
            <Text style={styles.footerText}>
              Pact — Contract negotiation, done right.
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}
