import { useSession } from "@/state/session";

import AuthForm from "../components/AuthForm";

export default function SignIn() {
  const { signIn } = useSession();
  return <AuthForm title="Sign In" submitLabel="Sign In" onSubmit={signIn} />;
}
