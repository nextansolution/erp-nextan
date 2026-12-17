import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { BancosRegistro } from './bancos/bancos.registro';
import { ContasBancariasController } from './bancos/contas.controller';
import { ContratosController } from './contratos/contratos.controller';
import { ContratosService } from './contratos/contratos.service';
import { CobrancaService } from './financeiro/cobranca.service';
import { EstornoService } from './financeiro/estorno';
import { LancamentosController } from './financeiro/lancamentos.controller';
import { RotinaDiaria, RotinasController } from './financeiro/rotinas';
import { AuditoriaController } from './auditoria/auditoria.controller';
import { AuditoriaService } from './auditoria/auditoria.service';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { CnpjController } from './cnpj/cnpj.controller';
import { AuthGuard, Publico } from './common/auth';
import { config } from './config';
import { DbModule } from './db/db.module';
import { EmpresaController } from './empresa/empresa.controller';
import { ItensController } from './itens/itens.controller';
import { ItensService } from './itens/itens.service';
import { PessoasController } from './pessoas/pessoas.controller';
import { PessoasService } from './pessoas/pessoas.service';
import { UsuariosController } from './usuarios/usuarios.controller';
import { UsuariosService } from './usuarios/usuarios.service';

@Controller()
class SaudeController {
  @Publico()
  @Get('saude')
  saude() {
    return { ok: true };
  }
}
import { OsController } from './os/os.controller';
import { MeiosPagamentoController } from './pagamento/meios-pagamento.controller';
import { PixController } from './pagamento/pix.controller';
import { OsService } from './os/os.service';
import { OsEmailService } from './os/os-email.service';
import { PedidosController } from './pedidos/pedidos.controller';
import { PedidosService } from './pedidos/pedidos.service';
import { RelatoriosController } from './relatorios/relatorios.controller';
import { RelatoriosService } from './relatorios/relatorios.service';
import { IndicesService } from './indices/indices.service';
import { ReajusteService } from './contratos/reajuste.service';
import { EmailController, LeituraEmails, MensagensController } from './email/email.controller';
import { EmailService } from './email/email.service';
import { TransporteEmail, TransporteReal, TransporteSimulado } from './email/transporte';
import { BoletoEmailService } from './financeiro/boleto-email';
import Anthropic from '@anthropic-ai/sdk';
import { AssistenteController } from './assistente/assistente.controller';
import { AssistenteService } from './assistente/assistente.service';
import { IaController } from './ia/ia.controller';
import { CLIENTE_ANTHROPIC, CLIENTE_IA_LOCAL, ProvedorIa } from './ia/provedor';
import { FiscalController } from './fiscal/fiscal.controller';
import { NcmService } from './fiscal/ncm.service';
import { PerfisFiscaisController } from './fiscal/perfis.controller';
import { SugestaoFiscalService } from './fiscal/sugestao.service';
import { NfseController } from './nfse/nfse.controller';
import { NfseService } from './nfse/nfse.service';
import { TransporteSefin } from './nfse/sefin';
import { BoletoWhatsappService } from './whatsapp/boleto-whatsapp';
import { TransporteCloudApi, TransporteWhatsapp, TransporteWhatsappSimulado } from './whatsapp/cloud-api';
import { Transcritor, TranscritorWhisper } from './whatsapp/transcricao';
import { WhatsappController, WhatsappWebhookController } from './whatsapp/whatsapp.controller';
import { WhatsappService } from './whatsapp/whatsapp.service';
import { AgendaController } from './agenda/agenda.controller';
import { AgendaService } from './agenda/agenda.service';
import { AvisoAgendaService } from './agenda/aviso-agenda';
import { UsoIaController } from './uso-ia/uso-ia.controller';
import { UsoIaService } from './uso-ia/uso-ia.service';
import { ModulosController } from './modulos/modulos.controller';
import { ModuloGuard } from './modulos/modulo.guard';
import { ModulosService } from './modulos/modulos.service';
import { MigracaoController } from './migracao/migracao.controller';
import { MigracaoService } from './migracao/migracao.service';
import { MapeadorIa } from './migracao/mapeador-ia';

@Module({
  imports: [DbModule, ScheduleModule.forRoot(), JwtModule.register({ secret: config.jwtSegredo, signOptions: { expiresIn: config.jwtExpiracao as any } })],
  controllers: [
    SaudeController,
    AuthController,
    EmpresaController,
    UsuariosController,
    PessoasController,
    ItensController,
    CnpjController,
    AuditoriaController,
    ContasBancariasController,
    ContratosController,
    LancamentosController,
    RotinasController, OsController, PedidosController, EmailController, MensagensController, RelatoriosController, AssistenteController, MeiosPagamentoController, PixController, PerfisFiscaisController, FiscalController, NfseController, WhatsappController, WhatsappWebhookController, AgendaController, IaController, UsoIaController, ModulosController, MigracaoController],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    // Depois do AuthGuard: bloqueia rotas de módulo que a empresa não tem ligado.
    { provide: APP_GUARD, useClass: ModuloGuard },
    EstornoService,
    MigracaoService, MapeadorIa,
    ModulosService,
    AuditoriaService, AuthService, UsuariosService, PessoasService, ItensService, BancosRegistro, ContratosService, CobrancaService, RotinaDiaria, IndicesService, ReajusteService, OsService, OsEmailService, PedidosService, RelatoriosService,
    { provide: TransporteEmail, useFactory: () => (config.emailSimulado ? new TransporteSimulado() : new TransporteReal()) },
    EmailService, BoletoEmailService, LeituraEmails,
    AssistenteService, NcmService, SugestaoFiscalService, UsoIaService,
    NfseService, TransporteSefin,
    { provide: TransporteWhatsapp, useFactory: () => (config.whatsappSimulado ? new TransporteWhatsappSimulado() : new TransporteCloudApi()) },
    { provide: Transcritor, useClass: TranscritorWhisper },
    WhatsappService, BoletoWhatsappService, AgendaService, AvisoAgendaService,
    ProvedorIa,
    { provide: CLIENTE_ANTHROPIC, useFactory: () => (config.anthropicChave ? new Anthropic({ apiKey: config.anthropicChave, maxRetries: 2, timeout: 120_000 }) : null) },
    // IA gratuita no servidor: o Ollama entende o formato da API da Anthropic. Sem GPU é lenta, por isso o prazo longo.
    { provide: CLIENTE_IA_LOCAL, useFactory: () => (config.iaLocalUrl ? new Anthropic({ apiKey: 'ollama', baseURL: config.iaLocalUrl, maxRetries: 0, timeout: 600_000 }) : null) },
  ],
})
export class AppModule {}
