import Reader from "@/components/Reader";
export const metadata = {
  title: "Чтение",
  robots: { index: false, follow: false },
};
export default function Page() {
  return <Reader />;
}
