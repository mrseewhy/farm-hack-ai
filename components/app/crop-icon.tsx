/** Small crop illustrations shared by the sample chat and crop picker. */
export function CropIcon({ crop, className }: { crop: string; className: string }) {
  return (
    <svg aria-hidden className={className} viewBox="0 0 48 48" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {crop === "maize" ? (
        <g transform="rotate(27 24 24)">
          <rect x="14" y="3" width="20" height="36" rx="10" fill="#ffc945" stroke="#d98916" strokeWidth="1.5"/>
          <path d="M21 5v23m6-23v21M15 12h18m-18 6h18m-18 6h18" stroke="#e69b19" strokeWidth="1.6"/>
          <path d="M25 44Q7 40 7 15q16 8 18 29" fill="#88b747"/>
          <path d="M20 44Q18 22 41 12q-4 29-21 32" fill="#2e8346"/>
          <path d="M23 40q4-11 12-19" stroke="#aad56d" strokeWidth="2"/>
        </g>
      ) : crop === "pepper" ? (
        <>
          <path d="M5 40Q20 34 21 18c2-17 26-12 20 4Q33 43 5 42Z" fill="#e84a2b" stroke="#b3311a" strokeWidth="1.5"/>
          <path d="M16 37q12-6 12-18" stroke="#ff9d64" strokeWidth="3"/>
          <path d="m22 13 8-6 8 2 5 8-7-3-4 4-3-5Z" fill="#368348"/>
          <path d="M34 11q0-6 7-8" stroke="#368348" strokeWidth="4"/>
        </>
      ) : crop === "cassava" ? (
        <>
          <path d="M25 42 24 20" stroke="#bd6139" strokeWidth="3"/>
          <path d="M24 25Q14 10 24 2q8 6 0 23Q24 10 40 7q-1 13-16 18 14-10 23-3-6 9-23 3 13-2 17 11-9 2-17-11Q14 39 6 36q3-11 18-11-15 6-23-3 7-7 23 3Q7 19 8 7q15 3 16 18" fill="#438c48"/>
          <path d="M24 8v17m-11-13 11 13 11-13M7 23l17 2 17-2" stroke="#b6dc79" strokeWidth="1.6"/>
        </>
      ) : crop === "tomato" ? (
        <>
          <path d="M24 12C-4 3 1 45 24 44 47 45 52 3 24 12Z" fill="#eb593b"/>
          <path d="M11 27q-1-5 4-8" stroke="#ffae75" strokeWidth="3"/>
          <path d="m24 11-1-8 4 1-1 7 12-3-8 6 6 4-11-2-6 5 1-6-10-2 9-2-4-5Z" fill="#26774b"/>
        </>
      ) : crop === "yam" ? (
        <g transform="rotate(38 24 24)">
          <rect x="14" y="4" width="20" height="40" rx="10" fill="#996339"/>
          <path d="M15 17h7m6 6h5m-18 7h6m4 7h7" stroke="#613f27" strokeWidth="2"/>
          <ellipse cx="24" cy="10" rx="9" ry="5" fill="#f4e3ad" stroke="#bb8546" strokeWidth="2"/>
        </g>
      ) : (
        <path d="M7 41Q13 23 34 13 18 24 14 36q27 4 28-31Q1 4 10 33Z" fill="#54963c"/>
      )}
    </svg>
  );
}
