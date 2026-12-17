import { Component, OnInit } from '@angular/core';
import { LocalDataSource } from 'ng2-smart-table';
import { HttpParams } from '@angular/common/http';
import { NbToastrService } from '@nebular/theme';

import { EscPessoaService, EscPessoaFilters } from '../esc-pessoa.service';

/*
 * Lista das pessoas da Escola a serem migradas para o Cadastro Único.
 * Nesta etapa só lista: a migração (botões) entra no próximo passo.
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

  /*
   * Botão de processar o lote e botão de gravar a linha:
   * a migração da Escola ainda não existe no back-end.
   */
  onCreateConfirm(_event: any): void {
    this.avisarMigracaoIndisponivel();
  }

  onEditarLinha(_event: any): void {
    this.avisarMigracaoIndisponivel();
  }

  private avisarMigracaoIndisponivel(): void {
    this.toastrService.warning(
      'A migração das pessoas da Escola será liberada no próximo passo.',
      'Atenção',
    );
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
