import {
    Connection,
    Keypair,
    TransactionMessage,
    VersionedTransaction,
    type Commitment
} from "@solana/web3.js";

import { appConfig } from "../core/config.js";
import { logger } from "../core/logger.js";

const JUPITER_QUOTE_URL = "https://quote-api.jup.ag/v6/quote";
const JUPITER_SWAP_URL = "https://quote-api.jup.ag/v6/swap";

/** Well-known Solana Mainnet token mints. */
export const TOKEN_MINTS: Record<string, string> = {
    SOL: "So11111111111111111111111111111111111111112",
    USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"
};

export interface JupiterQuote {
    inputMint: string;
    outputMint: string;
    inAmount: string;
    outAmount: string;
    otherAmountThreshold: string;
    swapMode: string;
    slippageBps: number;
    routePlan: unknown[];
}

export interface SwapRequest {
    inputMint: string;
    outputMint: string;
    amountLamports: number;
    slippageBps?: number;
}

export interface SwapResult {
    signature: string;
    inputMint: string;
    outputMint: string;
    inAmount: string;
    outAmount: string;
}

export class JupiterSwapProtocol {
    constructor(
        private readonly connection: Connection,
        private readonly slippageBps: number = 50
    ) { }

    /** Fetch a swap quote from Jupiter v6. */
    async getQuote(request: SwapRequest): Promise<JupiterQuote> {
        const slippage = request.slippageBps ?? this.slippageBps;
        const url = new URL(JUPITER_QUOTE_URL);
        url.searchParams.set("inputMint", request.inputMint);
        url.searchParams.set("outputMint", request.outputMint);
        url.searchParams.set("amount", String(request.amountLamports));
        url.searchParams.set("slippageBps", String(slippage));

        const response = await fetch(url.toString());
        if (!response.ok) {
            const body = await response.text();
            throw new Error(`Jupiter quote failed (${response.status}): ${body}`);
        }

        return (await response.json()) as JupiterQuote;
    }

    /** Execute a swap: get quote → build transaction → sign → send. */
    async executeSwap(signer: Keypair, request: SwapRequest): Promise<SwapResult> {
        const quote = await this.getQuote(request);

        logger.info(
            `jupiter_quote in=${quote.inAmount} ${request.inputMint.slice(0, 8)}... ` +
            `out=${quote.outAmount} ${request.outputMint.slice(0, 8)}...`
        );

        const swapResponse = await fetch(JUPITER_SWAP_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                quoteResponse: quote,
                userPublicKey: signer.publicKey.toBase58(),
                wrapAndUnwrapSol: true,
                dynamicComputeUnitLimit: true,
                prioritizationFeeLamports: "auto"
            })
        });

        if (!swapResponse.ok) {
            const body = await swapResponse.text();
            throw new Error(`Jupiter swap build failed (${swapResponse.status}): ${body}`);
        }

        const swapData = (await swapResponse.json()) as { swapTransaction: string };
        const swapTransactionBuf = Buffer.from(swapData.swapTransaction, "base64");
        const transaction = VersionedTransaction.deserialize(swapTransactionBuf);

        // Sign the transaction with the agent's keypair
        transaction.sign([signer]);

        // Send the signed versioned transaction
        const signature = await this.connection.sendRawTransaction(transaction.serialize(), {
            skipPreflight: false,
            maxRetries: 3
        });

        // Confirm
        const latestBlockhash = await this.connection.getLatestBlockhash();
        await this.connection.confirmTransaction(
            {
                signature,
                blockhash: latestBlockhash.blockhash,
                lastValidBlockHeight: latestBlockhash.lastValidBlockHeight
            },
            appConfig.commitment
        );

        return {
            signature,
            inputMint: request.inputMint,
            outputMint: request.outputMint,
            inAmount: quote.inAmount,
            outAmount: quote.outAmount
        };
    }
}
