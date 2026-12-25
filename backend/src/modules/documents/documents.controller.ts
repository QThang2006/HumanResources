import {
    BadRequestException,
    Body,
    Controller,
    Delete,
    Get,
    Headers,
    Param,
    ParseIntPipe,
    Post,
    Req,
    UploadedFile,
    UseGuards,
    UseInterceptors,
} from '@nestjs/common';

import { FileInterceptor } from '@nestjs/platform-express';

import { DocumentsService } from './documents.service';
import type { RagContextInput } from './documents.service';

import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';

import { User, UserRole } from '../../entities/user.entity';

@Controller('documents')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPERADMIN, UserRole.HR, UserRole.MANAGER, UserRole.EMPLOYEE)
export class DocumentsController {
    constructor(
        private readonly documentsService: DocumentsService,
    ) {}

    // =========================
    // 1. LẤY DANH SÁCH DOCUMENT
    // =========================
    @Get()
    findAll(@Req() request: { user: User }) {
        return this.documentsService.findAll(request.user.role);
    }

    @Delete(':id')
    @Roles(UserRole.SUPERADMIN, UserRole.HR)
    deleteDocument(
        @Param('id', ParseIntPipe) documentId: number,
    ) {
        return this.documentsService.deleteDocument(documentId);
    }

    // =========================
    // 2. UPLOAD PDF KNOWLEDGE BASE
    // =========================
    @Post('upload')
    @Roles(UserRole.SUPERADMIN, UserRole.HR)
    @UseInterceptors(
        FileInterceptor('file', {
            dest: './uploads/documents',

            limits: {
                fileSize: 10 * 1024 * 1024, // 10MB
            },

            fileFilter: (req, file, callback) => {
                if (file.mimetype !== 'application/pdf') {
                    return callback(
                        new BadRequestException(
                            'Chỉ chấp nhận file PDF.',
                        ),
                        false,
                    );
                }

                callback(null, true);
            },
        }),
    )
    uploadPdf(
        @UploadedFile() file: Express.Multer.File,
        @Req() request: { user: User },
        @Body('visibility') visibility?: string,
    ) {
        if (!file) {
            throw new BadRequestException(
                'Vui lòng chọn file PDF.',
            );
        }

        return this.documentsService.uploadPdf(
            file,
            request.user.id,
            visibility,
        );
    }

    // =========================
    // 3. RAG SEARCH
    // =========================
    @Post('search')
    searchKnowledgeBase(
        @Req() request: { user: User },
        @Body()
        body: {
            query: string;
            topK?: number;
        },
    ) {
        const query = body.query?.trim();

        if (!query) {
            throw new BadRequestException(
                'Vui lòng nhập câu hỏi cần tìm kiếm.',
            );
        }

        const topK = Math.min(
            Math.max(body.topK ?? 3, 1),
            10,
        );

        return this.documentsService.searchKnowledgeBase(
            query,
            topK,
            request.user.role,
        );
    }

    @Post('workflow-search')
    searchKnowledgeBaseThroughWorkflow(
        @Req() request: { user: User },
        @Body()
        body: {
            query: string;
            topK?: number;
        },
        @Headers('authorization') authorization: string,
    ) {
        const query = body.query?.trim();

        if (!query) {
            throw new BadRequestException(
                'Vui lòng nhập câu hỏi cần tìm kiếm.',
            );
        }

        const topK = Math.min(
            Math.max(body.topK ?? 3, 1),
            10,
        );

        return this.documentsService.searchThroughWorkflow(
            query,
            topK,
            authorization,
            request.user.role,
        );
    }

    @Post('rag-answer')
    generateGroundedAnswer(
        @Req() request: { user: User },
        @Body()
        body: {
            query: string;
            contexts: RagContextInput[];
        },
    ) {
        return this.documentsService.answerForRole(
            body.query,
            body.contexts,
            request.user.role,
        );
    }
}
