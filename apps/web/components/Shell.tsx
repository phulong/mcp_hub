import Nav from "./Nav";
export default function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (<><Nav /><main><h1>{title}</h1>{children}</main></>);
}
