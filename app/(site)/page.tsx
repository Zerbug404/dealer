import { signInWithGoogle } from "@/modules/accounts/auth-actions";
import { Button } from "@/ui/button";
import { GoogleMark } from "@/ui/google-mark";

export default function Home() {
  return (
    <main className="flex flex-1 items-center py-16">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 sm:px-6">
        <h1 className="max-w-2xl text-title font-semibold text-text sm:text-display">
          B2B commerce for Sri Lankan importers, wholesalers and distributors
        </h1>
        <p className="max-w-xl text-body-lg text-text-secondary">
          DEALER is in a private pilot. Sign in to set up your business.
        </p>
        <form action={signInWithGoogle}>
          <input type="hidden" name="next" value="/w" />
          <Button type="submit" size="lg">
            <GoogleMark />
            Sign in with Google
          </Button>
        </form>
      </div>
    </main>
  );
}
