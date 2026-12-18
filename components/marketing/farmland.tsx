/** The foreground meets the footer. Keep the artwork wide enough for the rows on small screens. */
export function Farmland({ behindForm = false, behindChat = false }: { behindForm?: boolean | "wide"; behindChat?: boolean }) {
  return (
    <div aria-hidden className="mt-10 -mb-px flex justify-center overflow-hidden sm:mt-12">
      <svg
        viewBox="0 0 1440 190"
        preserveAspectRatio={behindChat ? "none" : undefined}
        className={`block w-full min-w-[136%] shrink-0 sm:min-w-[820px] ${behindChat ? "max-h-[20dvh] [@media(max-height:670px)]:max-h-[10dvh]" : ""}`}
        fill="none"
      >
        <g className={behindForm === "wide" ? "lg:-translate-x-90" : behindForm ? "lg:-translate-x-76" : undefined}>
          <circle cx="963" cy="103" r="57" fill="#f2ce72" className="dark:opacity-80" />
          <g stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="text-primary">
            <path d="M816 57q9 -2 15 5q5 -9 15 -10M860 33q6 0 10 4q3 -6 10 -7M884 59q6 -1 11 4q4 -7 10 -7" />
          </g>
        </g>
        <path d="M0 98Q140 42 325 79T663 99Q835 54 993 93T1240 91T1440 52V190H0Z" fill="#c9dbc0" className="dark:fill-[#344c39]" />
        <path d="M0 72Q151 74 335 114T709 112Q895 92 1105 119Q1280 51 1440 70V190H0Z" fill="#94b78b" className="dark:fill-[#2a513c]" />
        <g fill="#326c48">
          <g className={behindChat ? "md:translate-x-[300px] md:translate-y-6 lg:translate-x-[240px]" : undefined}>
            <path d="M300 114V74l32 -23 33 23v40h-23V87h-18v27ZM369 76h61v38h-61ZM340 51h60l30 21h-61Z" />
            <path d="M282 114V83q-25 0 -14 -24q-1 -12 12 -20q17 -6 18 16q12 18 -10 27v32ZM448 118V79q-24 -2 -12 -28q1 -24 15 -29q17 5 15 31q11 23 -12 26v39Z" />
          </g>
          <path d="M1133 112l3 -46q-23 6 -25 -10q-24 -4 -9 -22q6 -13 16 -10q15 -22 36 -6q25 -6 28 16q22 16 -4 25q-10 14 -34 7l4 46ZM1196 99V72q-25 -1 -16 -16q10 -18 27 -10q17 -1 18 14q0 12 -22 12v27Z" />
        </g>
        <path d="M0 87Q217 53 551 131T1016 137Q1245 65 1440 87V190H0Z" fill="#477e52" />
        <path d="M0 131Q233 63 580 150Q837 89 1034 126T1440 102V190H0Z" fill="#236b45" />
        <g stroke="#85b270" strokeWidth="3">
          <path d="M0 151Q187 92 432 124M0 175Q167 113 398 129M66 190Q213 126 414 134M164 190Q289 135 439 139M269 190Q342 145 463 145" />
          <path d="M1440 122Q1260 158 1090 135M1440 141Q1284 168 1132 148M1440 161Q1302 179 1178 162" />
        </g>
        <path d="M0 168Q214 201 466 151Q785 76 1118 154Q1293 194 1440 170V190H0Z" fill="#193e2a" />
        <path d="M0 169Q284 191 499 159Q770 119 1062 158Q1310 192 1440 167V190H0Z" fill="#121713" />
      </svg>
    </div>
  );
}
