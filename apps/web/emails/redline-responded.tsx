import { Button, Text } from "@react-email/components";
import { EmailLayout } from "./layout";

interface RedlineRespondedEmailProps {
  responderOrgName: string;
  contractTitle: string;
  decision: "accepted" | "rejected";
  redlineText: string;
  contractLink: string;
}

export default function RedlineRespondedEmail({
  responderOrgName,
  contractTitle,
  decision,
  redlineText,
  contractLink,
}: RedlineRespondedEmailProps) {
  const isAccepted = decision === "accepted";
  const decisionColor = isAccepted ? "#166534" : "#991b1b";
  const decisionBg = isAccepted ? "#dcfce7" : "#fee2e2";
  const decisionBorder = isAccepted ? "#86efac" : "#fecaca";
  const decisionText = isAccepted ? "Accepted" : "Rejected";

  return (
    <EmailLayout
      preview={`Your proposed change was ${decision} — "${contractTitle}"`}
    >
      <Text style={{ fontSize: "16px", color: "#1a1a1a", margin: "0 0 16px" }}>
        <strong>{responderOrgName}</strong> has responded to your proposed change in{" "}
        <strong>{contractTitle}</strong>.
      </Text>
      <div
        style={{
          backgroundColor: decisionBg,
          border: `1px solid ${decisionBorder}`,
          borderRadius: "4px",
          display: "inline-block",
          margin: "0 0 20px",
          padding: "6px 14px",
        }}
      >
        <Text style={{ color: decisionColor, fontSize: "14px", fontWeight: "700", margin: "0" }}>
          {decisionText}
        </Text>
      </div>
      <div
        style={{
          backgroundColor: "#f9fafb",
          border: "1px solid #e5e7eb",
          borderRadius: "4px",
          margin: "0 0 24px",
          padding: "12px 16px",
        }}
      >
        <Text style={{ color: "#6b7280", fontSize: "12px", margin: "0 0 4px", fontWeight: "500" }}>
          Your proposed change:
        </Text>
        <Text style={{ color: "#374151", fontSize: "13px", margin: "0", fontFamily: "monospace" }}>
          {redlineText}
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
