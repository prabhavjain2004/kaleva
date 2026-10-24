import { Spinner } from "@/components/ui/spinner";

/**
 * Shown while a screen loads (UX_0.6.8): a ring and one plain word, centred in the space the page will fill. It appears
 * after a short wait, so a fast page never flashes it. Screens whose layout is known use skeletons instead.
 */
export function PageLoading({ label = "Loading" }: { label?: string }) {
  return (
    <div
      data-page-loading
      className="animate-loading-in flex min-h-[50dvh] flex-col items-center justify-center gap-3"
      aria-busy="true"
    >
      <Spinner size="lg" label="" />
      <p role="status" className="text-sm text-text-muted">
        {label}
      </p>
    </div>
  );
}
