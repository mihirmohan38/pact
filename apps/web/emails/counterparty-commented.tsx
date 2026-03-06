import { Button, Text } from "@react-email/components";
import { EmailLayout } from "./layout";

interface CounterpartyCommentedEmailProps {
  commenterName: string;
  contractTitle: string;
  commentBody: string;
  contractLink: string;
}

export default function CounterpartyCommentedEmail({
  commenterName,
  contractTitle,
  commentBody,
  contractLink,
}: CounterpartyCommentedEmailProps) {
  return (
    <EmailLayout preview={`${commenterName} commented on "${contractTitle}"`}>
      <Text style={{ fontSize: "16px", color: "#1a1a1a", margin: "0 0 16px" }}>
        <strong>{commenterName}</strong> posted a comment on{" "}
        <strong>{contractTitle}</strong>.
      </Text>
      <div
        style={{
          backgroundColor: "#f9fafb",
          border: "1px solid #e5e7eb",
          borderLeft: "3px solid #166534",
          borderRadius: "4px",
          margin: "0 0 24px",
          padding: "12px 16px",
        }}
      >
        <Text style={{ color: "#374151", fontSize: "14px", margin: "0", fontStyle: "italic" }}>
          "{commentBody}"
        </Text>
      </div>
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
        View contract
      </Button>
    </EmailLayout>
  );
}
