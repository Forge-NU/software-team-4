import { useSession } from "@/state/session";

import AuthForm from "../components/AuthForm";

export default function CreateAccount() {
  const { createAccount } = useSession();
  // The backend rejects passwords shorter than 6 characters.
  return (
    <AuthForm
      title="Create Account"
      submitLabel="Create Account"
      onSubmit={createAccount}
      minPasswordLength={6}
    />
  );
}
