import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { auth, signToken } from "../../lib/auth";
import { prisma } from "../../lib/db";
import { ApiError, handle, parse } from "../../lib/http";

const login = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(1) });
const register = login.extend({ name: z.string().min(1).max(80), password: z.string().min(8) });
const pub = { id: true, email: true, name: true, role: true } as const;

export const authRoutes = Router()
  // New accounts are always customers; organizers come from the seed
  .post("/register", handle(async (req) => {
    const { name, email, password } = parse(register, req.body);
    if (await prisma.user.findUnique({ where: { email } })) throw new ApiError(409, "Email already registered");
    const user = await prisma.user.create({ data: { name, email, passwordHash: await bcrypt.hash(password, 10) }, select: pub });
    return { user, token: signToken(user.id) };
  }, 201))
  .post("/login", handle(async (req) => {
    const { email, password } = parse(login, req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new ApiError(401, "Wrong email or password");
    return { user: { id: user.id, email: user.email, name: user.name, role: user.role }, token: signToken(user.id) };
  }))
  .get("/me", auth(), handle((req) => prisma.user.findUniqueOrThrow({ where: { id: req.user.id }, select: pub })));
