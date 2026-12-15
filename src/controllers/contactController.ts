
import type { Request, Response } from "express";
import { sendEmail } from "../utils/sendEmail.js";

export async function sendContactMessage(req: Request, res: Response) {
    try {
        const { name, email, subject, message } = req.body;

        if (!name || !email || !subject || !message) {
            return res.status(400).json({
                message: "Please complete all fields."
            });
        }

        const escapeHTML = (value: string) =>
            value.replace(/[&<>"']/g, (char) => ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;"
            })[char] || char);

        await sendEmail({
            to: process.env.CONTACT_EMAIL!,
            subject: `Contact Form: ${subject}`,
            html: `
                <h2>New Contact Message</h2>
                <p><strong>Name:</strong> ${escapeHTML(name)}</p>
                <p><strong>Email:</strong> ${escapeHTML(email)}</p>
                <p><strong>Subject:</strong> ${escapeHTML(subject)}</p>
                <p><strong>Message:</strong></p>
                <p>${escapeHTML(message).replace(/\n/g, "<br>")}</p>
            `
        });

        return res.status(200).json({
            message: "Your message has been sent successfully."
        });

    } catch (error) {
        console.error("CONTACT EMAIL ERROR:", error);

        return res.status(500).json({
            message: "Unable to send your message. Please try again."
        });
    }
}
