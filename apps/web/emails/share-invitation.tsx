import { Button, Text, Link } from "@react-email/components";
import { EmailLayout } from "./layout";

interface ShareInvitationEmailProps {
  sharerName: string;
  contractTitle: string;
  role: string;
  magicLink: string;
}

const roleDescriptions: Record<string, string> = {
  viewer: "view the contract",
  commenter: "view and comment on the contract",
  reviewer: "view, comment, and propose changes to the contract",
  editor: "view, comment, propose changes, and edit the contract",
};

export default function ShareInvitationEmail({
  sharerName,
  contractTitle,
  role,
  magicLink,
}: ShareInvitationEmailProps) {
  const roleDescription = roleDescriptions[role] ?? "access the contract";

  return (
    <EmailLayout preview={`${sharerName} shared "${contractTitle}" with you on Pact`}>
      <Text style={{ fontSize: "16px", color: "#1a1a1a", margin: "0 0 16px" }}>
        <strong>{sharerName}</strong> has shared a contract with you on Pact.
      </Text>
      <Text style={{ fontSize: "20px", fontWeight: "600", color: "#1a1a1a", margin: "0 0 8px" }}>
        {contractTitle}
      </Text>
      <Text style={{ fontSize: "14px", color: "#6b7280", margin: "0 0 24px" }}>
        You have been invited to {roleDescription}.
      </Text>
      <Button
        href={magicLink}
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
        Open contract
      </Button>
      <Text style={{ fontSize: "12px", color: "#9ca3af", margin: "24px 0 0" }}>
        This link expires in 7 days and can only be used once. After your first sign-in,{" "}
        use your account to access the contract.
      </Text>
      <Text style={{ fontSize: "12px", color: "#9ca3af", margin: "8px 0 0" }}>
        If you can't click the button, copy this link:{" "}
        <Link href={magicLink} style={{ color: "#166534" }}>
          {magicLink}
        </Link>
      </Text>
    </EmailLayout>
  );
}
