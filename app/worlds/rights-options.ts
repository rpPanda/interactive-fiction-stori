// The three answers to "whose book is it", as the author reads them on the bring-in and rights pages. Plain data, for client components.
export const RIGHTS: { value: string; title: string; note: string }[] = [
  { value: "wrote_it", title: "I wrote it, and I hold the rights", note: "You haven’t signed the right to adapt it over to a publisher or anyone else." },
  { value: "permission", title: "I have written permission from the person who holds the rights", note: "For example from the author, their estate, or the publisher who holds them." },
  { value: "public_domain_us", title: "It is in the public domain in the United States", note: "Usually because it was first published in 1930 or earlier." },
];
