
import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

interface EmailOptions {
    to: string;
    subject: string;
    html: string;
}

export async function sendEmail({
    to,
    subject,
    html,
}: EmailOptions) {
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

// DELIVERY EMAIL
interface DeliveryEmailOptions {
    buyerEmail: string;
    buyerName: string;
    orderId: string;
    listingTitle: string;
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (char) => {
        const entities: Record<string, string> = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
        };

        return entities[char];
    });
}

export async function sendDeliveryEmail({
    buyerEmail,
    buyerName,
    orderId,
    listingTitle,
}: DeliveryEmailOptions) {
    const frontendUrl = process.env.FRONTEND_URL;

    if (!frontendUrl) {
        throw new Error("FRONTEND_URL is not configured");
    }

    const deliveryUrl = `${frontendUrl}/my-orders`;
    return sendEmail({
        to: buyerEmail,
        subject: "Your Castmind Socials purchase is ready",
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
                <h2>Hello ${buyerName},</h2>

                <p>Your purchase of <strong>${listingTitle}</strong>
                is ready for delivery.</p>

                <p>Sign in to your Castmind Socials account to securely
                access your purchased account details.</p>

                <a href="${deliveryUrl}"
                   style="display:inline-block;padding:12px 22px;
                   background:#10B981;color:white;text-decoration:none;
                   border-radius:6px;">
                    View My Delivery
                </a>

                <p>For your security, we never include account passwords
                directly in emails.</p>

                <p>Thank you for using Castmind Socials.</p>
            </div>
        `,
    });
}

interface SellerOrderEmailOptions {
    sellerEmail: string;
    sellerName: string;
    orderId: string;
    listingTitle: string;
    amount: number;
    deliveryMethod: "automatic" | "manual";
    deliveryDeadline: Date | null;
}

interface VerificationEmailOptions {
    email: string;
    name: string;
    verificationUrl: string;
}

export async function sendVerificationEmail({
    email,
    name,
    verificationUrl,
}: VerificationEmailOptions) {
    return sendEmail({
        to: email,
        subject: "Verify your Castmind Socials email",
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
                <h2>Hello ${escapeHtml(name)},</h2>

                <p>Thank you for registering with Castmind Socials.</p>

                <p>Please verify your email address to activate your account.</p>

                <a href="${verificationUrl}"
                   style="display:inline-block;padding:12px 22px;
                   background:#10B981;color:white;text-decoration:none;
                   border-radius:6px;">
                    Verify My Email
                </a>

                <p>This link expires in 15 minutes.</p>

                <p>If you did not create this account, you can ignore this email.</p>
            </div>
        `,
    });
}

interface PasswordResetEmailOptions {
    email: string;
    name: string;
    resetUrl: string;
}

export async function sendPasswordResetEmail({
    email,
    name,
    resetUrl,
}: PasswordResetEmailOptions) {
    return sendEmail({
        to: email,
        subject: "Reset your Castmind Socials password",
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
                <h2>Hello ${escapeHtml(name)},</h2>

                <p>We received a request to reset your password.</p>

                <a href="${resetUrl}"
                   style="display:inline-block;padding:12px 22px;
                   background:#10B981;color:white;text-decoration:none;
                   border-radius:6px;">
                    Reset My Password
                </a>

                <p>This link expires in 15 minutes and can only be used once.</p>

                <p>If you did not request a password reset, ignore this email.</p>
            </div>
        `,
    });
}

export async function sendSellerOrderEmail({
    sellerEmail,
    sellerName,
    orderId,
    listingTitle,
    amount,
    deliveryMethod,
    deliveryDeadline,
}: SellerOrderEmailOptions) {
    const frontendUrl = process.env.FRONTEND_URL;

    if (!frontendUrl) {
        throw new Error("FRONTEND_URL is not configured");
    }

    const dashboardUrl = `${frontendUrl}/seller-dashboard`;

    const deadlineText =
        deliveryMethod === "manual" && deliveryDeadline
            ? deliveryDeadline.toLocaleString("en-NG", {
                dateStyle: "full",
                timeStyle: "short",
                timeZone: "Africa/Lagos",
            })
            : "Not required — automatic delivery";

    return sendEmail({
        to: sellerEmail,
        subject: "New sale on Castmind Socials",
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
                <h2>Hello ${sellerName},</h2>

                <p>Congratulations! You have received a new order.</p>

                <p><strong>Listing:</strong> ${listingTitle}</p>

                <p><strong>Amount paid:</strong>
                ₦${(amount / 100).toLocaleString("en-NG")}</p>

                <p><strong>Delivery method:</strong> ${deliveryMethod}</p>

                <p><strong>Delivery deadline:</strong> ${deadlineText}</p>

                <a href="${dashboardUrl}"
                   style="display:inline-block;padding:12px 22px;
                   background:#10B981;color:white;text-decoration:none;
                   border-radius:6px;">
                    Open Seller Dashboard
                </a>

                <p>Thank you for selling on Castmind Socials.</p>
            </div>
        `,
    });
}
