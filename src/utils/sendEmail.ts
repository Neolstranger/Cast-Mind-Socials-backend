import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

interface EmailOptions {
    to: string;
    subject: string;
    html: string;
}

export async function sendEmail({ to, subject, html }: EmailOptions) {
    const { data, error } = await resend.emails.send({
        from: "Castmind Socials <onboarding@resend.dev>",
        to,
        subject,
        html,
    });

    if (error) {
        console.error("EMAIL ERROR:", error);
        throw new Error("Unable to send email");
    }

    return data;
}