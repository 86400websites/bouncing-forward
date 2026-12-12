type RecordedWebinar = {
  slug: string;
  title: string;
  youtubeId: string;
  shareImage?: string;
  interactiveWorkbook: string;
  pdfWorkbook: string;
  mailchimpTag: string;
  published: boolean;
};

const webinars: RecordedWebinar[] = [
  {
    slug: "everyone-thinks-youre-fine",
    title: "Everyone Thinks You're Fine. But, Are You Really?",
    youtubeId: "38Nblo13BPw",
    shareImage: "/assets/webinar/everyone-thinks-youre-fine.jpg",
    interactiveWorkbook: "everyone-thinks-youre-fine-workbook.html",
    pdfWorkbook: "everyone-thinks-youre-fine-workbook.pdf",
    mailchimpTag: "webinar-everyone-thinks-youre-fine",
    published: true,
  },
];

export const publishedWebinars = webinars.filter(
  (webinar) => webinar.published,
);

export function recordedWebinarsIndexable() {
  return process.env.VERCEL_ENV !== "preview";
}

export function findPublishedWebinar(slug: string) {
  return publishedWebinars.find((webinar) => webinar.slug === slug);
}
