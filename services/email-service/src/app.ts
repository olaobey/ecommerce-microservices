import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import emailRoutes from './routes/email.routes';

const app: Express = express();

app.use(helmet());
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use('/api/notifications', emailRoutes);

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK', service: 'email-service' });
});

export default app;
