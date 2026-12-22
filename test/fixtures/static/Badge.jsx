export const Badge = <span className={clsx(
  "bg-[#fed]", active && "text-[12px]", ["ring-2", { "border-[7px]": active }],
  active ? "mb-[5px]" : "mb-[6px]",
)} id="#bad">Badge</span>;
export const Icon = <svg stroke={"#face"}><use href="#abc" /></svg>;
