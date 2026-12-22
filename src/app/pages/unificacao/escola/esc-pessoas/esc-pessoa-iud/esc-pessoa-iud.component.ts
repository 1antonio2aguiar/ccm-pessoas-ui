import { Component, OnInit } from '@angular/core';
import { LocalDataSource } from 'ng2-smart-table';
import { HttpParams } from '@angular/common/http';
import { NbDialogService, NbToastrService } from '@nebular/theme';

import { EscPessoaService, EscPessoaFilters } from '../esc-pessoa.service';
import {
  ConfirmarUnificacaoDialogComponent,
} from '../../../../../shared/components/confirmar-unificacao-dialog/confirmar-unificacao-dialog.component';
import {
  UnificacaoAutomaticaService,
} from '../../../../../shared/services/unificacao-automatica.service';
import {
  ControleMigracaoPessoaService,
} from '../../../../../shared/services/controle-migracao-pessoa.service';

type ResultadoMigracao = 'NOVO' | 'VINCULADO' | 'IGNORADO' | 'NAO_MIGRAR';

/*
 * Lista das pessoas da Escola a serem migradas para o Cadastro Único.
 * 💾 grava uma pessoa; ▶ processa um lote de 100 da lista.
 */
@Component({
  selector: 'ngx-esc-pessoa-iud',
  templateUrl: './esc-pessoa-iud.component.html',
  styleUrls: ['./esc-pessoa-iud.component.scss'],
})
export class EscPessoaIudComponent implements OnInit {

  source: LocalDataSource = new LocalDataSource();
  isLoading = false;
  mensagemErro = '';

  processandoLote = false;
  progressoLote = 0;
  etapaLote = '';
  detalheLote = '';
  totalProcessados = 0;
  totalVinculados = 0;
  totalIgnorados = 0;
  totalErros = 0;

  filtro: EscPessoaFilters = new EscPessoaFilters();

  settings = {
    mode: 'external',

    pager: {
      perPage: 8,
      display: true,
    },

    actions: {
      add: true,
      edit: true,
      delete: false,
      position: 'right',
    },

    add: {
      addButtonContent: '<i class="nb-play"></i>',
      createButtonContent: '',
      cancelButtonContent: '',
      confirmCreate: true,
      addMode: 'external',
    },

    edit: {
      editButtonContent: '<span class="icon-save-btn"></span>',
      saveButtonContent: '',
      cancelButtonContent: '',
      confirmSave: true,
    },

    rowClassFunction: (row: any) => {
      const status = row?.data?.statusCadastro;

      if (status === 'JA_EXISTE_CAD_UNICO') {
        return 'linha-status-cad-unico';
      }

      if (status === 'UNICO_ESCOLA') {
        return 'linha-status-unico-escola';
      }

      return '';
    },

    columns: {
      pessoa: {
        title: 'Pessoa',
        type: 'number',
        addable: false,
        filter: true,
        width: '90px',
        filterFunction: (_cell?: any, _search?: string) => true,
      },

      nome: {
        title: 'Nome',
        type: 'string',
        filter: true,
        width: '420px',
        filterFunction: (_cell?: any, _search?: string) => true,
      },

      statusCadastro: {
        title: 'Status',
        type: 'string',
        width: '200px',
        filter: {
          type: 'list',
          config: {
            selectText: 'Todos',
            list: [
              { value: 'JA_EXISTE_CAD_UNICO', title: 'Já existe no Cad. Único' },
              { value: 'UNICO_ESCOLA', title: 'Único na Escola' },
            ],
          },
        },
        filterFunction: (_cell?: any, _search?: string) => true,
        valuePrepareFunction: (value: string) => this.descreverStatusCadastro(value),
      },

      cgcCpf: {
        title: 'CPF',
        type: 'string',
        width: '180px',
        filter: true,
        filterFunction: (_cell?: any, _search?: string) => true,
      },

      dataNascimento: {
        title: 'Dt Nascimento',
        type: 'string',
        width: '140px',
        filter: true,
        filterFunction: (_cell?: any, _search?: string) => true,
      },
    },
  };

  constructor(
    private service: EscPessoaService,
    private toastrService: NbToastrService,
    private dialogService: NbDialogService,
    private unificacaoAutomaticaService: UnificacaoAutomaticaService,
    private controleMigracaoPessoaService: ControleMigracaoPessoaService,
  ) { }

  ngOnInit(): void {
    this.listar();

    this.source.onChanged().subscribe((change) => {
      if (change.action === 'filter') {
        this.onTableFilter(change.filter);
      }
    });
  }

  listar(): void {
    this.filtro = new EscPessoaFilters();
    this.execSearch(this.buildBaseParams());
  }

  onCreateConfirm(_event: any): void {
    this.processarLote();
  }

  /*
   * 💾 de uma linha. O status da lista só compara o CPF; a decisão
   * de vincular segue a mesma regra do Saneamento (nome e nascimento):
   * - CPF não existe no cadastro: cria a pessoa nova;
   * - automática: vincula;
   * - inválida: não grava;
   * - dúvida: abre o diálogo (Sim vincula, Não marca "não migrar").
   */
  async onEditarLinha(event: any): Promise<void> {
    const pessoa = event?.data;
    const pessoaId = Number(pessoa?.pessoa);

    if (!pessoaId) {
      this.toastrService.danger('Código da pessoa não encontrado.', 'Erro');
      return;
    }

    this.isLoading = true;

    try {
      const resultado = await this.migrarPessoa(pessoa, true);

      const mensagens: Record<ResultadoMigracao, string> = {
        NOVO: `Pessoa ${pessoaId} migrada para o Cadastro Único.`,
        VINCULADO: `Pessoa ${pessoaId} vinculada ao Cadastro Único.`,
        NAO_MIGRAR: 'Pessoa retirada da lista de migração.',
        IGNORADO: '',
      };

      if (resultado !== 'IGNORADO') {
        this.toastrService.success(mensagens[resultado], 'Sucesso');
        this.recarregar();
      }
    } catch (e: any) {
      console.error(`Erro ao processar a pessoa da Escola ${pessoaId}`, e);
      this.toastrService.danger(
        this.mensagemDoErro(e, 'Não foi possível processar a pessoa.'),
        `Pessoa ${pessoaId} não migrada`,
        { duration: 15000, destroyByClick: true, toastClass: 'toast-multilinha' },
      );
    } finally {
      this.isLoading = false;
    }
  }

  /*
   * Migra uma pessoa. Com perguntar = false (lote), os casos de
   * dúvida são ignorados em vez de abrir o diálogo.
   */
  private async migrarPessoa(pessoa: any, perguntar: boolean): Promise<ResultadoMigracao> {
    const pessoaId = Number(pessoa?.pessoa);
    const cpf = pessoa?.cgcCpfDigits || String(pessoa?.cgcCpf ?? '').replace(/\D/g, '');

    if (!cpf) {
      throw new Error(`CPF não encontrado para a pessoa ${pessoaId}.`);
    }

    const existente = await this.service.existeCpfCnpjNoCadUnico(cpf, 'F');

    if (!existente?.existe) {
      await this.service.processarCpfUnico(pessoaId);
      return 'NOVO';
    }

    const avaliacao = this.unificacaoAutomaticaService.avaliar(
      {
        nome: pessoa?.nome ?? null,
        cpfCnpj: cpf,
        dataNascimento: pessoa?.dataNascimento ?? null,
      },
      {
        nome: existente?.nome ?? null,
        cpfCnpj: existente?.cpfCnpj ?? cpf,
        dataNascimento: existente?.dataNascimento ?? null,
      },
    );

    if (avaliacao.decisao === 'AUTOMATICA') {
      await this.service.processarJaExisteCadUnico(pessoaId);
      return 'VINCULADO';
    }

    if (avaliacao.decisao === 'INVALIDA') {
      if (perguntar) {
        this.toastrService.danger(avaliacao.motivo, 'Dados incompatíveis');
      }
      return 'IGNORADO';
    }

    if (!perguntar) {
      return 'IGNORADO';
    }

    const confirmou = await this.dialogService
      .open(ConfirmarUnificacaoDialogComponent, {
        closeOnBackdropClick: false,
        context: {
          tituloOrigem: 'Escola',
          pessoaOrigem: {
            nome: pessoa?.nome ?? null,
            cpfCnpj: pessoa?.cgcCpf ?? cpf,
            dataNascimento: pessoa?.dataNascimento ?? null,
          },
          pessoaCadUnico: existente,
        },
      } as any)
      .onClose
      .toPromise();

    if (confirmou === false) {
      await this.controleMigracaoPessoaService.registrarNaoMigrar('ESCOLA', pessoaId);
      return 'NAO_MIGRAR';
    }

    if (confirmou !== true) {
      return 'IGNORADO';
    }

    await this.service.processarJaExisteCadUnico(pessoaId);
    return 'VINCULADO';
  }

  /*
   * ▶: processa um lote de 100 da lista (com os filtros da tela).
   * Os processados saem da lista; o próximo clique pega o lote seguinte.
   */
  private async processarLote(): Promise<void> {
    if (this.processandoLote) {
      this.toastrService.warning('Já existe um processamento em andamento.', 'Aviso');
      return;
    }

    this.processandoLote = true;
    this.isLoading = true;
    this.progressoLote = 0;
    this.totalProcessados = 0;
    this.totalVinculados = 0;
    this.totalIgnorados = 0;
    this.totalErros = 0;
    this.mensagemErro = '';
    this.etapaLote = 'Carregando lote...';
    this.detalheLote = 'Buscando registros no servidor.';

    try {
      const params = (this.filtro.params || this.buildBaseParams())
        .set('page', '0')
        .set('size', '100');

      const filtroLote = new EscPessoaFilters();
      filtroLote.params = params;

      const resposta = await this.service.pesquisar(filtroLote as any);
      const pessoas = (resposta?.escPessoas ?? []).map((p: any) => this.normalizePessoaRow(p));

      if (!pessoas.length) {
        this.toastrService.warning('Não há registros para processar.', 'Aviso');
        return;
      }

      this.etapaLote = 'Processando lote...';

      for (let i = 0; i < pessoas.length; i++) {
        const pessoa = pessoas[i];
        const pessoaId = Number(pessoa?.pessoa);

        this.detalheLote = `Registro ${i + 1} de ${pessoas.length}. Pessoa: ${pessoaId || 'não identificada'}.`;
        this.progressoLote = Math.round(((i + 1) / pessoas.length) * 100);

        try {
          const resultado = await this.migrarPessoa(pessoa, false);

          if (resultado === 'NOVO') this.totalProcessados++;
          if (resultado === 'VINCULADO') this.totalVinculados++;
          if (resultado === 'IGNORADO') this.totalIgnorados++;
        } catch (e: any) {
          this.totalErros++;
          console.error(`Erro ao processar a pessoa da Escola ${pessoaId}`, e);
          this.mensagemErro = `Pessoa ${pessoaId || 'não identificada'}: `
            + this.mensagemDoErro(e, 'Não foi possível processar a pessoa.');
        }
      }

      const resumo = `Lote finalizado. Novos: ${this.totalProcessados}. `
        + `Vinculados: ${this.totalVinculados}. Ignorados: ${this.totalIgnorados}. `
        + `Erros: ${this.totalErros}.`;

      if (this.totalErros > 0) {
        this.toastrService.warning(resumo, 'Finalizado com erros');
      } else {
        this.toastrService.success(resumo, 'Sucesso');
      }

      this.recarregar();
    } catch (e: any) {
      console.error('Erro ao executar o lote da Escola.', e);
      this.mensagemErro = this.mensagemDoErro(e, 'Erro ao executar o processamento em lote.');
      this.toastrService.danger(this.mensagemErro, 'Erro');
    } finally {
      this.processandoLote = false;
      this.isLoading = false;
    }
  }

  private recarregar(): void {
    this.execSearch(this.filtro.params || this.buildBaseParams());
  }

  /*
   * O backend devolve {"message": "...", "path": "..."}, às vezes como objeto
   * e às vezes como texto (JSON em string). Mostra só o "message".
   */
  private mensagemDoErro(e: any, padrao: string): string {
    let corpo = e?.error;

    if (typeof corpo === 'string') {
      const texto = corpo.trim();
      try {
        corpo = JSON.parse(texto);
      } catch {
        return texto || e?.message || padrao;
      }
    }

    const mensagem = corpo?.message || corpo?.mensagem || corpo?.detail;
    if (typeof mensagem === 'string' && mensagem.trim()) {
      return mensagem.trim();
    }

    if (e?.status === 0) {
      return 'Sem resposta da API. Verifique se o backend está rodando.';
    }

    return padrao;
  }

  private buildBaseParams(): HttpParams {
    return new HttpParams()
      .set('page', String(this.filtro.pagina))
      .set('size', String(this.filtro.itensPorPagina));
  }

  onTableFilter(change: any): void {
    let params = this.buildBaseParams();

    const filtersArray = change?.filters ?? [];

    const pessoaFilter = filtersArray.find((f: any) => f.field === 'pessoa');
    const nomeFilter = filtersArray.find((f: any) => f.field === 'nome');
    const statusFilter = filtersArray.find((f: any) => f.field === 'statusCadastro');
    const cpfFilter = filtersArray.find((f: any) => f.field === 'cgcCpf');
    const nascimentoFilter = filtersArray.find((f: any) => f.field === 'dataNascimento');

    const pessoa = String(pessoaFilter?.search ?? '').replace(/\D/g, '');
    const nome = String(nomeFilter?.search ?? '').trim();
    const statusCadastro = String(statusFilter?.search ?? '').trim();
    const cpfDigits = String(cpfFilter?.search ?? '').replace(/\D/g, '');
    const nascRaw = String(nascimentoFilter?.search ?? '').trim();

    if (pessoa.length > 0) {
      params = params.set('pessoa', pessoa);
    }

    if (nome.length > 0) {
      params = params.set('nome', nome);
    }

    if (statusCadastro.length > 0) {
      params = params.set('statusCadastro', statusCadastro);
    }

    /*
     * O back-end compara o CPF inteiro: só filtra com 11 dígitos.
     */
    if (cpfDigits.length === 11) {
      params = params.set('cpf', cpfDigits);
    }

    const m = nascRaw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (m) {
      params = params.set('dataNascimento', `${m[3]}-${m[2]}-${m[1]}`);
    }

    this.execSearch(params);
  }

  private execSearch(params: HttpParams): void {
    this.filtro.params = params;
    this.mensagemErro = '';

    this.isLoading = true;
    this.service.pesquisar({ ...this.filtro, params } as any)
      .then(({ escPessoas, total }) => {
        this.filtro.totalRegistros = total ?? 0;

        const lista = (escPessoas ?? []).map((p: any) => this.normalizePessoaRow(p));
        this.source.load(lista);
      })
      .catch((e) => {
        console.error(e);
        this.source.load([]);
        this.mensagemErro = 'Não foi possível carregar a lista da Escola.';
        this.toastrService.danger('Erro ao carregar a lista da Escola.', 'Erro');
      })
      .finally(() => {
        this.isLoading = false;
      });
  }

  private normalizePessoaRow(p: any): any {
    const digits = String(p?.cgcCpf ?? '').replace(/\D/g, '');

    const dnRaw = p?.dataNascimento ?? '';

    let dataNascimento = '';
    if (dnRaw) {
      const s = String(dnRaw).substring(0, 10);
      const parts = s.split('-');
      dataNascimento = parts.length === 3
        ? `${parts[2]}/${parts[1]}/${parts[0]}`
        : String(dnRaw);
    }

    return {
      ...p,
      cgcCpfDigits: digits,
      cgcCpf: digits ? this.formatCpf(digits.padStart(11, '0')) : '',
      dataNascimento,
    };
  }

  private descreverStatusCadastro(status: string): string {
    switch (status) {
      case 'JA_EXISTE_CAD_UNICO':
        return 'Já existe no Cad. Único';
      case 'UNICO_ESCOLA':
        return 'Único na Escola';
      default:
        return status ?? '';
    }
  }

  private formatCpf(d: string): string {
    return `${d.substring(0, 3)}.${d.substring(3, 6)}.${d.substring(6, 9)}-${d.substring(9, 11)}`;
  }
}
