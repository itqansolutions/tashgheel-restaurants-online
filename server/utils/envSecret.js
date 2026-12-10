/**
 * Reads a secret from the environment.
 *
 * There is deliberately no default. This repository is public, so a hardcoded
 * fallback is a published key: anyone who reads the code could sign or verify
 * with it. A missing secret stops the process at startup instead of quietly
 * running with a value the whole world knows.
 */
module.exports = function envSecret(name) {
    const value = process.env[name];
    if (!value || !String(value).trim()) {
        throw new Error(`[security] ${name} is not set. Refusing to start: sessions cannot be signed or verified without it.`);
    }
    return value;
};
