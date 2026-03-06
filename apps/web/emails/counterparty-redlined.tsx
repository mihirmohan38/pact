import { Button, Text } from "@react-email/components";
import { EmailLayout } from "./layout";

interface CounterpartyRedlinedEmailProps {
  commenterName: string;
  contractTitle: string;
  redlineText: string;
  contractLink: string;
}

export default function CounterpartyRedlinedEmail({
  commenterName,
  contractTitle,
  redlineText,
  contractLink,
}: CounterpartyRedlinedEmailProps) {
  return (
    <EmailLayout preview={`${commenterName} proposed a change to "${contractTitle}"`}>
      <Text style={{ fontSize: "16px", color: "#1a1a1a", margin: "0 0 16px" }}>
        <strong>{commenterName}</strong> proposed a change to{" "}
        <strong>{contractTitle}</strong>.
      </Text>
      <div
        style={{
          backgroundColor: "#fef2f2",
          border: "1px solid #fecaca",
          borderLeft: "3px solid #991b1b",
          borderRadius: "4px",
          margin: "0 0 24px",
          padding: "12px 16px",
        }}
      >
        <Text style={{ color: "#374151", fontSize: "13px", margin: "0 0 4px", fontWeight: "500" }}>
          Proposed change:
        </Text>
        <Text style={{ color: "#374151", fontSize: "14px", margin: "0", fontFamily: "monospace" }}>
          {redlineText}
        </Text>
      </div>
      <Text style={{ fontSize: "14px", color: "#6b7280", margin: "0 0 24px" }}>
        Review the change and accept or reject it in Pact.
      </Text>
      <Button
        href={contractLink}
        style={{
          backgroundColor: "#166534",
          borderRadius: "6px",
          color: "#ffffff",
          display: "inline-block",
          fontSize: "14px",
          fontWeight: "600",
          padding: "12px 24px",
          textDecoration: "none",
        }}
      >
        Review change
      </Button>
    </EmailLayout>
  );
}
