import { Text } from "@react-email/components";
import { EmailLayout } from "./layout";

interface AccessRevokedEmailProps {
  contractTitle: string;
}

export default function AccessRevokedEmail({ contractTitle }: AccessRevokedEmailProps) {
  return (
    <EmailLayout preview={`Your access to "${contractTitle}" has been removed`}>
      <Text style={{ fontSize: "16px", color: "#1a1a1a", margin: "0 0 16px" }}>
        Your access to the following contract has been removed:
      </Text>
      <Text style={{ fontSize: "18px", fontWeight: "600", color: "#1a1a1a", margin: "0 0 24px" }}>
        {contractTitle}
      </Text>
      <Text style={{ fontSize: "14px", color: "#6b7280", margin: "0" }}>
        If you believe this was done in error, please contact the contract owner directly.
      </Text>
    </EmailLayout>
  );
}
