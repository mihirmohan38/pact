import { Button, Text, Link } from "@react-email/components";
import { EmailLayout } from "./layout";

interface LinkExpiringSoonEmailProps {
  contractTitle: string;
  expiresAt: string;
  manageLink: string;
}

export default function LinkExpiringSoonEmail({
  contractTitle,
  expiresAt,
  manageLink,
}: LinkExpiringSoonEmailProps) {
  return (
    <EmailLayout preview={`Share access for "${contractTitle}" expires soon`}>
      <Text style={{ fontSize: "16px", color: "#1a1a1a", margin: "0 0 16px" }}>
        A collaborator's access to <strong>{contractTitle}</strong> is expiring soon.
      </Text>
      <Text style={{ fontSize: "14px", color: "#6b7280", margin: "0 0 24px" }}>
        Access expires: <strong>{expiresAt}</strong>
      </Text>
      <Text style={{ fontSize: "14px", color: "#1a1a1a", margin: "0 0 24px" }}>
        If you'd like to extend their access, open the Share dialog in the contract editor
        and update their expiry date.
      </Text>
      <Button
        href={manageLink}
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
        Manage access
      </Button>
    </EmailLayout>
  );
}
