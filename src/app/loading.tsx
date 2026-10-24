import { PageLoading } from "@/components/shared/page-loading";

/**
 * Shown while any screen without its own loading file waits for the server: the public menu, receipt, pay and restaurant
 * pages and the sign-in screens. Without it a phone sees a blank page until the first byte arrives. Staff and platform
 * screens keep their own, so their sidebar and top bar stay put.
 */
export default function Loading() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <PageLoading />
    </div>
  );
}
